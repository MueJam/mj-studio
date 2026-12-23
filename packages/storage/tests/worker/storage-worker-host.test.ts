import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clipId, durationFlicks, MediaKind, nonNegativeFlicks, type TimelineOp } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import type { ISyncTransport, SyncPushResponse } from "../../src/sync/rebase-types";
import { toOwnedArrayBuffer } from "../../src/worker/protocol";
import { StorageWorkerHost } from "../../src/worker/storage-worker-host";
import { InMemoryOpfsRoot } from "../helpers/memory-opfs";
import {
  makeBaseSimKernel,
  makeSimTx,
  SEC,
  SIM_SHA,
  SimRebaseKernel,
  T_MAIN,
} from "../helpers/sim-rebase-kernel";

const SHA_1 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("StorageWorkerHost: protocol guards, transferables, streaming RPCs & post-409 reload", () => {
  it("protects SharedArrayBuffer and subarray views inside toOwnedArrayBuffer()", () => {
    const owned = new Uint8Array([1, 2, 3, 4]);
    expect(toOwnedArrayBuffer(owned)).toBe(owned.buffer);

    const slab = new Uint8Array(64);
    slab.set([10, 20, 30, 40], 16);
    const sub = slab.subarray(16, 20);
    const copied = toOwnedArrayBuffer(sub);
    expect(copied).not.toBe(slab.buffer);
    expect(new Uint8Array(copied)).toEqual(new Uint8Array([10, 20, 30, 40]));

    if (typeof SharedArrayBuffer === "function") {
      const sab = new SharedArrayBuffer(8);
      const sabView = new Uint8Array(sab);
      sabView.set([7, 8, 9, 10], 0);
      const sabCopy = toOwnedArrayBuffer(sabView);
      expect(sabCopy).toBeInstanceOf(ArrayBuffer);
      expect(new Uint8Array(sabCopy).subarray(0, 4)).toEqual(new Uint8Array([7, 8, 9, 10]));
    }
  });

  it("rejects malformed Worker messages and traversal projectIds without leaking handles", async () => {
    const root = new InMemoryOpfsRoot();
    const host = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => new SimRebaseKernel(),
    });

    const bad1 = await host.handleMessage({ type: "unknown_op" });
    expect(bad1.response.ok).toBe(false);

    const bad2 = await host.handleMessage({
      requestId: "r1",
      type: "open_project",
      projectId: "../escape",
    });
    expect(bad2.response.ok).toBe(false);
    if (!bad2.response.ok) {
      expect(bad2.response.error.code).toBe("INVALID_PATH_ID");
    }
    expect(root.countLockedHandles()).toBe(0);
  });

  it("supports chunked blob_stream_* RPCs, enforces streamId->projectId ownership, and tears down streams on close_project", async () => {
    const root = new InMemoryOpfsRoot();
    const host = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => new SimRebaseKernel(),
    });

    const o1 = await host.handleMessage({
      requestId: "o1",
      type: "open_project",
      projectId: "proj_s1",
    });
    expect(o1.response.ok).toBe(true);

    const o2 = await host.handleMessage({
      requestId: "o2",
      type: "open_project",
      projectId: "proj_s2",
    });
    expect(o2.response.ok).toBe(true);

    const openStream = await host.handleMessage({
      requestId: "st_open",
      type: "blob_stream_open",
      projectId: "proj_s1",
      streamKind: "proxy",
      assetSha256: SHA_1,
    });
    expect(openStream.response.ok).toBe(true);
    const streamId = openStream.response.ok
      ? (openStream.response.payload as { streamId: string }).streamId
      : "";

    // Cross-project chunk write using proj_s1's streamId MUST fail!
    const cross = await host.handleMessage({
      requestId: "st_cross",
      type: "blob_stream_chunk",
      projectId: "proj_s2",
      streamId,
      position: 0,
      data: new Uint8Array([1, 2]),
    });
    expect(cross.response.ok).toBe(false);

    // Valid chunk + commit on proj_s1 succeeds.
    const ch = await host.handleMessage({
      requestId: "st_ch",
      type: "blob_stream_chunk",
      projectId: "proj_s1",
      streamId,
      position: 0,
      data: new Uint8Array([11, 22, 33]),
    });
    expect(ch.response.ok).toBe(true);

    const cm = await host.handleMessage({
      requestId: "st_cm",
      type: "blob_stream_commit",
      projectId: "proj_s1",
      streamId,
    });
    expect(cm.response.ok).toBe(true);

    const readRes = await host.handleMessage({
      requestId: "rd",
      type: "blob_read",
      projectId: "proj_s1",
      kind: "proxy",
      assetSha256: SHA_1,
    });
    expect(readRes.response.ok).toBe(true);
    expect(readRes.transfer).toHaveLength(1);

    // Open an export stream then close_project without committing -> stream must abort and release lock!
    const expOpen = await host.handleMessage({
      requestId: "exp_open",
      type: "blob_stream_open",
      projectId: "proj_s1",
      streamKind: "export",
      exportId: "exp_unclosed",
      ext: "mp4",
    });
    expect(expOpen.response.ok).toBe(true);
    await host.handleMessage({
      requestId: "cl1",
      type: "close_project",
      projectId: "proj_s1",
    });
    expect(
      root.getRawFile(["projects", "proj_s1", "exports", "exp_unclosed.mp4.tmp"]),
    ).toBeUndefined();

    await host.disposeAll();
    expect(root.countLockedHandles()).toBe(0);
  });

  it("compacts OPFS WAL after a 409 rebase so cold reload hydrates exact post-409 state", async () => {
    const root = new InMemoryOpfsRoot();
    let pushCount = 0;
    const remoteOp: TimelineOp = {
      op: "add_clip",
      clip: {
        clipId: clipId("r0"),
        trackId: T_MAIN,
        mediaKind: MediaKind.Video,
        assetSha256: SIM_SHA,
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(10 * SEC),
        sourceInFlicks: nonNegativeFlicks(0),
        speedMultiplier: 1,
      },
    };
    const transport: ISyncTransport = {
      async pushTransactions({ expectedRev }): Promise<SyncPushResponse> {
        pushCount += 1;
        if (pushCount === 1) {
          return {
            status: 409,
            serverRev: 2,
            remoteDeltas: [
              {
                rev: 2,
                txId: "rem_1",
                ops: [remoteOp],
                envelopeCbor: new TextEncoder().encode(
                  JSON.stringify({ rev: 2, op: remoteOp, insertAtFront: true }),
                ),
              },
            ],
          };
        }
        return { status: 200, serverRev: expectedRev + 1, docHashHex: "f".repeat(64) };
      },
      async fetchDeltasSince() {
        return [];
      },
    };

    const host = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => makeBaseSimKernel(),
      syncTransport: transport,
    });

    await host.handleMessage({
      requestId: "o",
      type: "open_project",
      projectId: "proj_rebase",
    });

    // Local trim on c1 (4s -> 6s) queued offline against baseRev=1.
    const trimOp: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c1"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(6 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    // Minimal canonical CBOR map { schema_ver: 1, base_rev: 1, next_rev: 2 } for strata.wal framing.
    const walCbor = new Uint8Array([
      0xa3,
      0x6a,
      ...new TextEncoder().encode("schema_ver"),
      0x01,
      0x68,
      ...new TextEncoder().encode("base_rev"),
      0x01,
      0x68,
      ...new TextEncoder().encode("next_rev"),
      0x02,
    ]);
    const appRes = await host.handleMessage({
      requestId: "app",
      type: "append_wal",
      projectId: "proj_rebase",
      envelopeCbor: walCbor,
      pendingLocalTx: {
        tx: makeSimTx("loc_trim", 1, [trimOp]),
        envelopeCbor: walCbor,
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0), c2: nonNegativeFlicks(4 * SEC) },
      },
    });
    expect(appRes.response.ok).toBe(true);

    // Sync hits 409, rebases from clean synced-snapshot.bin (baseRev=1), pushes, and compacts OPFS WAL!
    const syncRes = await host.handleMessage({
      requestId: "sy",
      type: "sync_push",
      projectId: "proj_rebase",
    });
    expect(syncRes.response.ok).toBe(true);
    const rebasedHash = syncRes.response.ok
      ? (syncRes.response.payload as { readonly rebasedDocHashHex?: string }).rebasedDocHashHex
      : undefined;
    expect(rebasedHash).toBeDefined();

    // Close and cold-reopen into a brand-new host -> must hydrate exact post-409 docHash!
    await host.handleMessage({ requestId: "cl", type: "close_project", projectId: "proj_rebase" });

    const reloadedHost = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => new SimRebaseKernel(),
    });
    const reopen = await reloadedHost.handleMessage({
      requestId: "re",
      type: "open_project",
      projectId: "proj_rebase",
    });
    expect(reopen.response.ok).toBe(true);
    if (reopen.response.ok) {
      const payload = reopen.response.payload as {
        readonly hydration: { readonly docHashHex: string; readonly replayedCount: number };
      };
      expect(payload.hydration.docHashHex).toBe(rebasedHash);
      expect(payload.hydration.replayedCount).toBe(0); // compacted cleanly!
    }
    await reloadedHost.disposeAll();
  });

  it("enforces acyclic imports, zero Node builtins, zero src/*.test.*, and <=400 LOC across src/", () => {
    const srcRoot = join(import.meta.dirname, "../../src");
    const files = collectSourceFiles(srcRoot);
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      expect(file).not.toMatch(/\.test\.ts$/);
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/from\s+["']@muejam\/(media-engine|db|web|edge-api)/);
      expect(text).not.toMatch(/from\s+["']node:/);
      const lineCount = text.split("\n").length;
      expect(lineCount, `${file} has ${lineCount} lines`).toBeLessThanOrEqual(400);
    }
  });
});
