import { describe, expect, it } from "vitest";
import { OpfsBlobStore } from "../../src/opfs/blob-store";
import {
  type BlobWriteChunk,
  type IBlobWriteStream,
  MIN_FREE_QUOTA_BYTES,
  validateProjectId,
} from "../../src/types";
import { InMemoryOpfsRoot } from "../helpers/memory-opfs";

const SHA_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SHA_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SHA_C = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const SHA_PIN = "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

/** Structural parity check against `T-012` `IIngestBlobStore` without importing `@muejam/media-engine`. */
interface StructuralIngestPort {
  hasProxy(assetSha256: string): Promise<boolean>;
  openProxyStream(assetSha256: string): Promise<IBlobWriteStream>;
  writePeaks(assetSha256: string, mjpkBytes: Uint8Array): Promise<void>;
}

describe("OpfsBlobStore, LruQuotaManager (<2 GiB), and PromotionStore", () => {
  it("satisfies structural IIngestBlobStore parity and commits out-of-order proxy streams", async () => {
    for (const supportsMove of [true, false]) {
      const root = new InMemoryOpfsRoot({ supportsMove });
      const projectId = validateProjectId(`proj_blob_${String(supportsMove)}`);
      const store = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });
      const ingestPort: StructuralIngestPort = store;

      expect(await ingestPort.hasProxy(SHA_A)).toBe(false);
      const stream = await ingestPort.openProxyStream(SHA_A);
      const writer = stream.writable.getWriter();
      const chunk2: BlobWriteChunk = {
        type: "write",
        position: 4,
        data: new Uint8Array([5, 6, 7]),
      };
      const chunk1: BlobWriteChunk = {
        type: "write",
        position: 0,
        data: new Uint8Array([1, 2, 3, 4]),
      };
      await writer.write(chunk2);
      await writer.write(chunk1);
      await writer.close();
      expect(await ingestPort.hasProxy(SHA_A)).toBe(false);

      await stream.commit();
      expect(await ingestPort.hasProxy(SHA_A)).toBe(true);
      expect(await store.readProxy(SHA_A)).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6, 7]));
      expect(root.countLockedHandles()).toBe(0);
    }
  });

  it("handles idempotent abort() safely while a WritableStreamDefaultWriter holds a lock", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_locked_abort");
    const store = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });
    const stream = await store.openProxyStream(SHA_A);
    const writer = stream.writable.getWriter();
    await writer.write({ type: "write", position: 0, data: new Uint8Array([9, 8, 7]) });

    // Calling abort() while writer is still locked MUST NOT throw TypeError!
    await stream.abort();
    await stream.abort();
    expect(root.countLockedHandles()).toBe(0);
    expect(await store.hasProxy(SHA_A)).toBe(false);
    expect(root.getRawFile(["projects", projectId, "media", `${SHA_A}.proxy.tmp`])).toBeUndefined();

    await expect(
      writer.write({ type: "write", position: 3, data: new Uint8Array([1]) }),
    ).rejects.toThrow();
    writer.releaseLock();
  });

  it("round-trips originals, peaks (.f32), semantic JSON, and export streams", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_kinds");
    const store = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });

    const orig = new Uint8Array([10, 20, 30, 40, 50, 60]);
    await store.writeOriginal(SHA_A, orig);
    expect(await store.hasOriginal(SHA_A)).toBe(true);
    expect(await store.readOriginal(SHA_A)).toEqual(orig);
    expect(await store.readOriginalSlice(SHA_A, 2, 3)).toEqual(new Uint8Array([30, 40, 50]));

    const peaks = new Uint8Array([0x4d, 0x4a, 0x50, 0x4b, 1, 2, 3, 4]);
    await store.writePeaks(SHA_A, peaks);
    expect(await store.hasPeaks(SHA_A)).toBe(true);
    expect(await store.readPeaks(SHA_A)).toEqual(peaks);

    const sem = JSON.stringify({ words: [{ text: "hello", startFlicks: 0 }] });
    await store.writeSemanticJson(SHA_A, sem);
    expect(await store.hasSemantic(SHA_A)).toBe(true);
    expect(await store.readSemanticJson(SHA_A)).toBe(sem);

    const exp = await store.openExportStream("exp_01", "mp4");
    const w = exp.writable.getWriter();
    await w.write({ type: "write", position: 0, data: new Uint8Array([0, 0, 0, 24]) });
    await w.close();
    await exp.commit();
    expect(root.getRawFile(["projects", projectId, "exports", "exp_01.mp4"])).toEqual(
      new Uint8Array([0, 0, 0, 24]),
    );
  });

  it("evicts oldest unpinned regenerable items under <2 GiB using single estimate() and protects originals & exports", async () => {
    const gib = 1024 * 1024 * 1024;
    const mib = 1024 * 1024;
    // Free space starts at 1.5 GiB (< 2 GiB); estimate() intentionally lags and never updates.
    const root = new InMemoryOpfsRoot({ quotaBytes: 10 * gib, usageBytes: 8.5 * gib });
    const projectId = validateProjectId("proj_lru");
    let nowMs = 1_000;
    const store = await OpfsBlobStore.open({
      root,
      quotaProvider: root,
      projectId,
      clockMs: () => {
        nowMs += 100;
        return nowMs;
      },
    });

    await store.writeOriginal(SHA_A, new Uint8Array(1024));
    // Pinned proxy must NOT be evicted; double-unpin clamp also verified.
    store.pinAsset(SHA_PIN);
    store.unpinAsset(SHA_PIN);
    store.unpinAsset(SHA_PIN); // clamped at 0, must NOT underflow to -1
    store.pinAsset(SHA_PIN); // back to 1 (pinned!)

    // Write 3 unpinned regenerable artifacts + 1 pinned proxy + 1 completed export.
    const writeProxy = async (sha: string, sizeBytes: number) => {
      const s = await store.openProxyStream(sha);
      const w = s.writable.getWriter();
      await w.write({ type: "write", position: 0, data: new Uint8Array(sizeBytes) });
      await w.close();
      await s.commit();
    };
    await writeProxy(SHA_PIN, 200 * 1024);
    await writeProxy(SHA_A, 400 * 1024); // oldest unpinned
    await store.writePeaks(SHA_B, new Uint8Array(300 * 1024)); // middle unpinned
    await store.writeSemanticJson(SHA_C, JSON.stringify({ data: "x".repeat(200 * 1024) })); // newest

    const exp = await store.openExportStream("done_export", "mp4");
    const ew = exp.writable.getWriter();
    await ew.write({ type: "write", position: 0, data: new Uint8Array(500 * 1024) });
    await ew.close();
    await exp.commit();

    // Require 1.5 GiB + 600 KiB free -> must evict SHA_A proxy (400 KiB) + SHA_B peaks (300 KiB) = 700 KiB!
    const targetFree = 1.5 * gib + 600 * 1024;
    root.estimateCallCount = 0;
    const rep = await store.enforceQuotaBudget(targetFree);
    expect(root.estimateCallCount).toBe(1);
    expect(rep.evictedCount).toBe(2);
    expect(await store.hasProxy(SHA_A)).toBe(false);
    expect(await store.hasPeaks(SHA_B)).toBe(false);
    expect(await store.hasSemantic(SHA_C)).toBe(true);
    expect(await store.hasProxy(SHA_PIN)).toBe(true);
    expect(await store.hasOriginal(SHA_A)).toBe(true);
    expect(root.getRawFile(["projects", projectId, "exports", "done_export.mp4"])).toBeDefined();

    // Demanding full 2 GiB free with only ~200 KiB evictable left must throw QUOTA_INSUFFICIENT without deleting original!
    await expect(store.enforceQuotaBudget(MIN_FREE_QUOTA_BYTES)).rejects.toMatchObject({
      code: "QUOTA_INSUFFICIENT",
    });
    expect(await store.hasOriginal(SHA_A)).toBe(true);
    expect(await store.hasProxy(SHA_PIN)).toBe(true);
    expect(mib).toBeGreaterThan(0);
  });

  it("recovers corrupt lru-index.json via directory scan (skipping .orig/exports, purging .tmp) without wiping promotion-index.json", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_rescan");
    const store = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });

    await store.writeOriginal(SHA_A, new Uint8Array([1, 2, 3]));
    await store.writePeaks(SHA_A, new Uint8Array(500));
    await store.transitionPromotionState(SHA_A, "Hashing");
    await store.transitionPromotionState(SHA_A, "Uploading");
    await store.transitionPromotionState(SHA_A, "Verified");
    const backed = await store.transitionPromotionState(SHA_A, "CloudBacked", {
      r2Key: "tenants/u1/proj/a.orig",
    });
    expect(backed.state).toBe("CloudBacked");
    expect(backed.r2Key).toBe("tenants/u1/proj/a.orig");

    // Illegal promotion jump must fail closed.
    await expect(store.transitionPromotionState(SHA_B, "CloudBacked")).rejects.toMatchObject({
      code: "INVALID_PROMOTION_TRANSITION",
    });

    // Inject corrupt lru-index.json + orphaned .tmp files across media/ and exports/ + completed export!
    root.setRawFile(
      ["projects", projectId, "lru-index.json"],
      new TextEncoder().encode("{bad json"),
    );
    root.setRawFile(["projects", projectId, "media", `${SHA_B}.proxy.tmp`], new Uint8Array([9, 9]));
    root.setRawFile(["projects", projectId, "exports", "orphan.mp4.tmp"], new Uint8Array([8, 8]));
    root.setRawFile(["projects", projectId, "exports", "final.mp4"], new Uint8Array([7, 7, 7]));

    // Reopen: lru-index rebuilds from disk, purges *.tmp, skips *.orig and exports/final.mp4, preserves CloudBacked!
    root.quotaBytes = 2_000;
    root.usageBytes = 1_800;
    const reopened = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });
    expect(reopened.getPromotionState(SHA_A).state).toBe("CloudBacked");
    expect(reopened.getPromotionState(SHA_A).r2Key).toBe("tenants/u1/proj/a.orig");
    expect(root.getRawFile(["projects", projectId, "media", `${SHA_B}.proxy.tmp`])).toBeUndefined();
    expect(root.getRawFile(["projects", projectId, "exports", "orphan.mp4.tmp"])).toBeUndefined();

    const rep = await reopened.enforceQuotaBudget(600);
    expect(rep.evictedCount).toBe(1); // peaks/SHA_A.f32 was re-indexed and evicted!
    expect(await reopened.hasPeaks(SHA_A)).toBe(false);
    expect(await reopened.hasOriginal(SHA_A)).toBe(true);
    expect(root.getRawFile(["projects", projectId, "exports", "final.mp4"])).toBeDefined();
  });

  it("truncates pre-existing larger .tmp staging file before writing shorter proxy stream", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_stale_tmp");
    const store = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });

    // Inject a stale 10-byte .tmp file after open() (e.g., interrupted writer).
    root.setRawFile(
      ["projects", projectId, "media", `${SHA_C}.proxy.tmp`],
      new Uint8Array([99, 99, 99, 99, 99, 99, 99, 99, 99, 99]),
    );
    const stream = await store.openProxyStream(SHA_C);
    const writer = stream.writable.getWriter();
    await writer.write({ type: "write", position: 0, data: new Uint8Array([1, 2, 3]) });
    await writer.close();
    await stream.commit();

    expect(await store.readProxy(SHA_C)).toEqual(new Uint8Array([1, 2, 3]));
    expect(root.countLockedHandles()).toBe(0);
  });

  it("removes .tmp when writer.abort() runs before stream.abort() and rejects tampered lru-index pointing at .orig", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_writer_abort_and_orig_guard");
    const store = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });

    // 1. writer.abort() (like proxy-transcoder output.cancel()) followed by stream.abort() MUST delete .tmp.
    const stream = await store.openProxyStream(SHA_A);
    const writer = stream.writable.getWriter();
    await writer.write({ type: "write", position: 0, data: new Uint8Array([1, 2, 3]) });
    await writer.abort("transcode failed");
    await stream.abort();
    expect(root.getRawFile(["projects", projectId, "media", `${SHA_A}.proxy.tmp`])).toBeUndefined();
    expect(root.countLockedHandles()).toBe(0);

    // 2. Tampered lru-index.json attempting to evict media/<sha>.orig must trigger rescan and protect .orig!
    await store.writeOriginal(SHA_A, new Uint8Array(1024));
    root.setRawFile(
      ["projects", projectId, "lru-index.json"],
      new TextEncoder().encode(
        JSON.stringify({
          schemaVer: 1,
          entries: [
            {
              key: `media/${SHA_A}.orig`,
              assetSha256: SHA_A,
              kind: "proxy",
              relPath: `media/${SHA_A}.orig`,
              sizeBytes: 1024,
              lastAccessedMs: 1,
            },
          ],
        }),
      ),
    );
    root.quotaBytes = 2000;
    root.usageBytes = 1900;
    const reopened = await OpfsBlobStore.open({ root, quotaProvider: root, projectId });
    await expect(reopened.enforceQuotaBudget(1000)).rejects.toMatchObject({
      code: "QUOTA_INSUFFICIENT",
    });
    expect(await reopened.hasOriginal(SHA_A)).toBe(true);
  });
});
