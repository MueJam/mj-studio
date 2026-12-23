import { clipId, durationFlicks, MediaKind, nonNegativeFlicks, type TimelineOp } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import type { ISyncTransport, SyncPushResponse } from "../../src/sync/rebase-types";
import {
  type BlobWriteChunk,
  type IBlobWriteStream,
  MAX_OPEN_STREAMS_PER_PROJECT,
  validateProjectId,
} from "../../src/types";
import { BlobStreamRegistry } from "../../src/worker/blob-stream-registry";
import { StorageWorkerHost } from "../../src/worker/storage-worker-host";
import { InMemoryOpfsRoot } from "../helpers/memory-opfs";
import {
  encodeSimCborEnvelope,
  makeBaseSimKernel,
  makeSimTx,
  SEC,
  SIM_SHA,
  SimRebaseKernel,
  T_MAIN,
} from "../helpers/sim-rebase-kernel";

describe("StorageWorkerHost regression guards (replay-on-append, stream cap, FIFO queue & Zod schemas)", () => {
  it("replays appended WAL envelopes into activeKernel so compact_snapshot and HTTP 200 sync_push persist latest state", async () => {
    const root = new InMemoryOpfsRoot();
    const clean200Transport: ISyncTransport = {
      async pushTransactions({ expectedRev }) {
        return { status: 200, serverRev: expectedRev + 1, docHashHex: "a".repeat(64) };
      },
      async fetchDeltasSince() {
        return [];
      },
    };
    const host = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => makeBaseSimKernel(),
      syncTransport: clean200Transport,
    });
    await host.handleMessage({ requestId: "o", type: "open_project", projectId: "proj_sync200" });

    const trimOp: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c1"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(7 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const walCbor = encodeSimCborEnvelope(1, 2, trimOp);
    const appRes = await host.handleMessage({
      requestId: "app",
      type: "append_wal",
      projectId: "proj_sync200",
      envelopeCbor: walCbor,
      pendingLocalTx: {
        tx: makeSimTx("t_trim", 1, [trimOp]),
        envelopeCbor: walCbor,
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0) },
      },
    });
    expect(appRes.response.ok).toBe(true);

    // Compact snapshot and sync cleanly (HTTP 200) -> snapshot.bin AND synced-snapshot.bin must reflect rev 2 (c1=7s)!
    const compRes = await host.handleMessage({
      requestId: "cmp",
      type: "compact_snapshot",
      projectId: "proj_sync200",
    });
    expect(compRes.response.ok).toBe(true);
    if (compRes.response.ok) {
      expect((compRes.response.payload as { readonly baseRev: number }).baseRev).toBe(2);
    }

    const syncRes = await host.handleMessage({
      requestId: "sy",
      type: "sync_push",
      projectId: "proj_sync200",
    });
    expect(syncRes.response.ok).toBe(true);
    await host.handleMessage({ requestId: "cl", type: "close_project", projectId: "proj_sync200" });

    // Cold reload into fresh host: must load snapshot at rev 2 with c1 duration = 7s (NOT stale rev 1)!
    let hydratedKernel: SimRebaseKernel | undefined;
    const host2 = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => {
        hydratedKernel = new SimRebaseKernel();
        return hydratedKernel;
      },
    });
    const reopen = await host2.handleMessage({
      requestId: "ro",
      type: "open_project",
      projectId: "proj_sync200",
    });
    expect(reopen.response.ok).toBe(true);
    expect(hydratedKernel?.snapshotRev()).toBe(2);
    expect(hydratedKernel?.mainClips.find((c) => c.id === "c1")?.durationFlicks).toBe(7 * SEC);
    await host2.disposeAll();
  });

  it("enforces MAX_OPEN_STREAMS_PER_PROJECT without leaking OPFS .tmp handles", async () => {
    const root = new InMemoryOpfsRoot();
    const host = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => new SimRebaseKernel(),
    });
    await host.handleMessage({ requestId: "o", type: "open_project", projectId: "proj_cap" });

    for (let i = 0; i < MAX_OPEN_STREAMS_PER_PROJECT; i += 1) {
      const sha = i.toString(16).padStart(64, "a");
      const r = await host.handleMessage({
        requestId: `s_${i}`,
        type: "blob_stream_open",
        projectId: "proj_cap",
        streamKind: "proxy",
        assetSha256: sha,
      });
      expect(r.response.ok).toBe(true);
    }
    const handlesBefore = root.countLockedHandles();
    const overflowSha = "f".repeat(64);
    const overflow = await host.handleMessage({
      requestId: "s_overflow",
      type: "blob_stream_open",
      projectId: "proj_cap",
      streamKind: "proxy",
      assetSha256: overflowSha,
    });
    expect(overflow.response.ok).toBe(false);
    if (!overflow.response.ok) {
      expect(overflow.response.error.code).toBe("LOCK_HELD");
    }
    expect(root.countLockedHandles()).toBe(handlesBefore);
    expect(
      root.getRawFile(["projects", "proj_cap", "media", `${overflowSha}.proxy.tmp`]),
    ).toBeUndefined();
    await host.disposeAll();
    expect(root.countLockedHandles()).toBe(0);
  });

  it("serializes close_project followed immediately by open_project strictly FIFO and rejects malformed pendingLocalTx/resolutions at Zod boundary", async () => {
    const root = new InMemoryOpfsRoot();
    const host = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => makeBaseSimKernel(),
    });
    await host.handleMessage({ requestId: "o1", type: "open_project", projectId: "proj_fifo" });

    // Fire close_project and open_project concurrently without awaiting close_project first!
    const [closeRes, reopenRes] = await Promise.all([
      host.handleMessage({ requestId: "c1", type: "close_project", projectId: "proj_fifo" }),
      host.handleMessage({ requestId: "o2", type: "open_project", projectId: "proj_fifo" }),
    ]);
    expect(closeRes.response.ok).toBe(true);
    expect(reopenRes.response.ok).toBe(true);

    // Malformed pendingLocalTx must be rejected at Zod trust boundary (not crash during rebase).
    const badPending = await host.handleMessage({
      requestId: "bad_tx",
      type: "append_wal",
      projectId: "proj_fifo",
      envelopeCbor: encodeSimCborEnvelope(1, 2),
      pendingLocalTx: { tx: { bad: true } },
    });
    expect(badPending.response.ok).toBe(false);
    if (!badPending.response.ok) {
      expect(badPending.response.error.code).toBe("SYNC_PROTOCOL_ERROR");
    }

    // Malformed resolutions map must be rejected at Zod trust boundary.
    const badRes = await host.handleMessage({
      requestId: "bad_res",
      type: "sync_push",
      projectId: "proj_fifo",
      resolutions: { c1: { action: "invalid_action" } },
    });
    expect(badRes.response.ok).toBe(false);
    if (!badRes.response.ok) {
      expect(badRes.response.error.code).toBe("SYNC_PROTOCOL_ERROR");
    }
    await host.disposeAll();
    expect(root.countLockedHandles()).toBe(0);
  });

  it("refuses empty-pending sync_push over unsynced WAL, rejects mismatched HTTP 200 serverRev, and aborts all remaining streams on partial error", async () => {
    const root = new InMemoryOpfsRoot();
    const badRevTransport: ISyncTransport = {
      async pushTransactions() {
        return { status: 200, serverRev: 99, docHashHex: "b".repeat(64) };
      },
      async fetchDeltasSince() {
        return [];
      },
    };
    const host = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => makeBaseSimKernel(),
      syncTransport: badRevTransport,
    });
    await host.handleMessage({ requestId: "o", type: "open_project", projectId: "proj_guards" });

    // Append WAL WITHOUT pendingLocalTx -> sync_push must fail closed rather than clobbering synced-snapshot.bin!
    await host.handleMessage({
      requestId: "a1",
      type: "append_wal",
      projectId: "proj_guards",
      envelopeCbor: encodeSimCborEnvelope(1, 2),
    });
    const emptySync = await host.handleMessage({
      requestId: "s1",
      type: "sync_push",
      projectId: "proj_guards",
    });
    expect(emptySync.response.ok).toBe(false);
    if (!emptySync.response.ok) {
      expect(emptySync.response.error.code).toBe("SYNC_PROTOCOL_ERROR");
    }

    // With pendingLocalTx, mismatched HTTP 200 serverRev (99 !== 3) must fail closed!
    const trimOp: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c1"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(5 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const env3 = encodeSimCborEnvelope(2, 3, trimOp);
    await host.handleMessage({
      requestId: "a2",
      type: "append_wal",
      projectId: "proj_guards",
      envelopeCbor: env3,
      pendingLocalTx: {
        tx: makeSimTx("t3", 2, [trimOp]),
        envelopeCbor: env3,
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0) },
      },
    });
    const badRevSync = await host.handleMessage({
      requestId: "s2",
      type: "sync_push",
      projectId: "proj_guards",
    });
    expect(badRevSync.response.ok).toBe(false);
    if (!badRevSync.response.ok) {
      expect(badRevSync.response.error.code).toBe("SYNC_PROTOCOL_ERROR");
    }
    await host.disposeAll();

    // BlobStreamRegistry.abortAllForProject must still abort stream #2 when stream #1 throws.
    const reg = new BlobStreamRegistry();
    const pid = validateProjectId("proj_reg_err");
    let secondAborted = false;
    const s1: IBlobWriteStream = {
      writable: new WritableStream<BlobWriteChunk>(),
      async commit() {},
      async abort() {
        throw new Error("boom");
      },
    };
    const s2: IBlobWriteStream = {
      writable: new WritableStream<BlobWriteChunk>(),
      async commit() {},
      async abort() {
        secondAborted = true;
      },
    };
    reg.register(pid, s1);
    reg.register(pid, s2);
    await expect(reg.abortAllForProject(pid)).rejects.toThrow("boom");
    expect(secondAborted).toBe(true);
  });

  it("persists pendingLocalTxs across cold reload for 409 rebase and rejects mismatched rebased serverRev", async () => {
    const root = new InMemoryOpfsRoot();
    const host1 = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => makeBaseSimKernel(),
    });
    await host1.handleMessage({ requestId: "o1", type: "open_project", projectId: "proj_offline" });
    await host1.handleMessage({
      requestId: "cmp0",
      type: "compact_snapshot",
      projectId: "proj_offline",
    });
    const trimC1: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c1"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(6 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const env2 = encodeSimCborEnvelope(1, 2, trimC1);
    const a1 = await host1.handleMessage({
      requestId: "a1",
      type: "append_wal",
      projectId: "proj_offline",
      envelopeCbor: env2,
      pendingLocalTx: {
        tx: makeSimTx("offline_1", 1, [trimC1]),
        envelopeCbor: env2,
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0), c2: nonNegativeFlicks(4 * SEC) },
      },
    });
    expect(a1.response.ok).toBe(true);
    await host1.handleMessage({
      requestId: "cl1",
      type: "close_project",
      projectId: "proj_offline",
    });

    // Cold reopen in a new host: pending-txs.json MUST survive and rebase against 409!
    const remoteAdd: TimelineOp = {
      op: "add_clip",
      clip: {
        clipId: clipId("r_srv"),
        trackId: T_MAIN,
        mediaKind: MediaKind.Video,
        assetSha256: SIM_SHA,
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(10 * SEC),
        sourceInFlicks: nonNegativeFlicks(0),
        speedMultiplier: 1,
      },
    };
    let returnBadServerRev = true;
    let calls = 0;
    const transport: ISyncTransport = {
      async pushTransactions({ expectedRev }): Promise<SyncPushResponse> {
        calls += 1;
        if (calls % 2 === 1) {
          return {
            status: 409,
            serverRev: 2,
            remoteDeltas: [
              {
                rev: 2,
                txId: "r_srv_1",
                ops: [remoteAdd],
                envelopeCbor: new TextEncoder().encode(
                  JSON.stringify({ rev: 2, op: remoteAdd, insertAtFront: true }),
                ),
              },
            ],
          };
        }
        return {
          status: 200,
          serverRev: returnBadServerRev ? 999 : expectedRev + 1,
          docHashHex: "c".repeat(64),
        };
      },
      async fetchDeltasSince() {
        return [];
      },
    };

    const host2 = new StorageWorkerHost({
      root,
      quotaProvider: root,
      kernelFactory: () => new SimRebaseKernel(),
      syncTransport: transport,
    });
    const o2 = await host2.handleMessage({
      requestId: "o2",
      type: "open_project",
      projectId: "proj_offline",
    });
    expect(o2.response.ok).toBe(true);

    // First sync returns mismatched rebased serverRev=999 -> must fail closed WITHOUT clearing pending-txs!
    const badSync = await host2.handleMessage({
      requestId: "sy_bad",
      type: "sync_push",
      projectId: "proj_offline",
    });
    expect(badSync.response.ok).toBe(false);
    if (!badSync.response.ok) {
      expect(badSync.response.error.code).toBe("SYNC_PROTOCOL_ERROR");
    }

    // Retry with valid serverRev -> succeeds cleanly, keeping the persisted offline trim on c1!
    returnBadServerRev = false;
    const okSync = await host2.handleMessage({
      requestId: "sy_ok",
      type: "sync_push",
      projectId: "proj_offline",
    });
    expect(okSync.response.ok).toBe(true);
    await host2.disposeAll();
  });
});
