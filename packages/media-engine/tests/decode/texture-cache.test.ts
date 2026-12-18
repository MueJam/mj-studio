import { describe, expect, it, vi } from "vitest";
import { assertCleanSummary, createDpbHandleAuditor } from "../../src/decode/dpb-auditor";
import { formatTextureCacheKey, TieredGpuTextureCache } from "../../src/decode/texture-cache";
import {
  type IDecodedFrameHandle,
  type IGpuTextureHandle,
  type TextureCacheKey,
  type TexturePixelFormat,
  TexturePoolExhaustedError,
} from "../../src/decode/types";

interface MockTextureHandle extends IGpuTextureHandle {
  readonly destroySpy: ReturnType<typeof vi.fn>;
}

function createMockTexture(
  widthPx: number,
  heightPx: number,
  format: TexturePixelFormat = "rgba8unorm",
): MockTextureHandle {
  const destroySpy = vi.fn();
  return {
    width: widthPx,
    height: heightPx,
    format,
    createView: () => ({}),
    destroy: destroySpy,
    destroySpy,
  };
}

function createMockFrame(timestampUs = 0): IDecodedFrameHandle {
  return {
    timestamp: timestampUs,
    duration: 33_333,
    displayWidth: 1280,
    displayHeight: 720,
    close: vi.fn(),
  };
}

function makeKey(
  ptsFlicks: number,
  format: TexturePixelFormat = "rgba8unorm",
  variant: "proxy" | "master" = "proxy",
): TextureCacheKey {
  return {
    assetSha256: "deadbeef",
    variant,
    ptsFlicks,
    format,
  };
}

describe("formatTextureCacheKey", () => {
  it("distinguishes asset, variant, PTS flicks, and SDR vs HDR format", () => {
    const sdrProxy = formatTextureCacheKey(makeKey(705_600_000, "rgba8unorm", "proxy"));
    const hdrProxy = formatTextureCacheKey(makeKey(705_600_000, "rgba16float", "proxy"));
    const sdrMaster = formatTextureCacheKey(makeKey(705_600_000, "rgba8unorm", "master"));

    expect(sdrProxy).toBe("deadbeef:proxy:705600000:rgba8unorm");
    expect(hdrProxy).toBe("deadbeef:proxy:705600000:rgba16float");
    expect(sdrMaster).toBe("deadbeef:master:705600000:rgba8unorm");
    expect(new Set([sdrProxy, hdrProxy, sdrMaster]).size).toBe(3);
  });
});

describe("TieredGpuTextureCache", () => {
  it("enforces exact 128 / 256 / 512 MiB budgets and 4 Bpp vs 8 Bpp byte sizing", () => {
    const cache128 = new TieredGpuTextureCache(128);
    const cache256 = new TieredGpuTextureCache(256);
    const cache512 = new TieredGpuTextureCache(512);

    expect(cache128.maxBudgetBytes).toBe(128 * 1024 * 1024);
    expect(cache256.maxBudgetBytes).toBe(256 * 1024 * 1024);
    expect(cache512.maxBudgetBytes).toBe(512 * 1024 * 1024);

    // 4096x4096 rgba8unorm = 64 MiB (4 Bpp); rgba16float = 128 MiB (8 Bpp)
    const sdrTex = createMockTexture(4096, 4096, "rgba8unorm");
    const hdrTex = createMockTexture(4096, 4096, "rgba16float");

    const leaseSdr = cache256.putAndPin(makeKey(1, "rgba8unorm"), sdrTex, 4096, 4096, "rgba8unorm");
    const leaseHdr = cache256.putAndPin(
      makeKey(1, "rgba16float"),
      hdrTex,
      4096,
      4096,
      "rgba16float",
    );

    expect(cache256.getStats()).toEqual({
      tierMiB: 256,
      maxBudgetBytes: 256 * 1024 * 1024,
      usedBytes: (64 + 128) * 1024 * 1024,
      entryCount: 2,
      pinnedCount: 2,
      hits: 0,
      misses: 0,
      evictions: 0,
    });

    leaseSdr.release();
    leaseHdr.release();
  });

  it("evictToFit frees unpinned LRU headroom and skips pinned entries", () => {
    const auditor = createDpbHandleAuditor();
    const cache = new TieredGpuTextureCache(128, auditor);

    // Three 4096x4096 rgba8unorm textures = 64 MiB each (budget 128 MiB)
    const texA = createMockTexture(4096, 4096, "rgba8unorm");
    const texB = createMockTexture(4096, 4096, "rgba8unorm");
    const texC = createMockTexture(4096, 4096, "rgba8unorm");
    const byteSize64MiB = 64 * 1024 * 1024;

    auditor.onTextureAllocate(byteSize64MiB);
    const leaseA = cache.putAndPin(makeKey(10), texA, 4096, 4096, "rgba8unorm");
    auditor.onTextureAllocate(byteSize64MiB);
    const leaseB = cache.putAndPin(makeKey(20), texB, 4096, 4096, "rgba8unorm");

    // Keep A pinned, release B so B is the only evictable entry even though A is LRU head
    leaseB.release();

    cache.evictToFit(byteSize64MiB);
    expect(texA.destroySpy).not.toHaveBeenCalled();
    expect(texB.destroySpy).toHaveBeenCalledTimes(1);
    expect(cache.getStats().evictions).toBe(1);
    expect(cache.getStats().usedBytes).toBe(byteSize64MiB);

    auditor.onTextureAllocate(byteSize64MiB);
    const leaseC = cache.putAndPin(makeKey(30), texC, 4096, 4096, "rgba8unorm");

    // Now both A and C are pinned (128 MiB); requesting 64 MiB must fail
    expect(() => cache.evictToFit(byteSize64MiB)).toThrow(TexturePoolExhaustedError);
    // Requesting larger than maxBudgetBytes fails immediately with 0 unpinned available
    try {
      cache.evictToFit(129 * 1024 * 1024);
      expect.unreachable("Should throw TexturePoolExhaustedError");
    } catch (error) {
      expect(error).toBeInstanceOf(TexturePoolExhaustedError);
      const exhausted = error as TexturePoolExhaustedError;
      expect(exhausted.availableUnpinnedBytes).toBe(0);
      expect(exhausted.maxBudgetBytes).toBe(128 * 1024 * 1024);
    }

    leaseA.release();
    leaseC.release();
    cache.invalidateAll();
    const summary = auditor.getSummary();
    expect(summary.allocatedTextures).toBe(summary.destroyedTextures + summary.liveTextures);
    expect(summary.liveTextures).toBe(0);
  });

  it("treats lease.release() as idempotent and updates LRU order on getAndPin()", () => {
    const cache = new TieredGpuTextureCache(128);
    const texA = createMockTexture(4096, 4096, "rgba8unorm");
    const texB = createMockTexture(4096, 4096, "rgba8unorm");
    const texC = createMockTexture(4096, 4096, "rgba8unorm");

    const leaseA1 = cache.putAndPin(makeKey(1), texA, 4096, 4096, "rgba8unorm");
    const leaseB = cache.putAndPin(makeKey(2), texB, 4096, 4096, "rgba8unorm");
    leaseA1.release();
    leaseB.release();

    // Touch A via getAndPin so B becomes LRU head; acquire two concurrent leases on A
    const leaseA2 = cache.getAndPin(makeKey(1));
    const leaseA3 = cache.getAndPin(makeKey(1));
    expect(leaseA2).not.toBeNull();
    expect(leaseA3).not.toBeNull();
    expect(cache.getAndPin(makeKey(999))).toBeNull();

    // Double-releasing leaseA2 must NOT unpin leaseA3
    leaseA2?.release();
    leaseA2?.release();
    expect(cache.getStats().pinnedCount).toBe(1);

    // Putting C evicts B (LRU head), keeping A alive
    const leaseC = cache.putAndPin(makeKey(3), texC, 4096, 4096, "rgba8unorm");
    expect(texB.destroySpy).toHaveBeenCalledTimes(1);
    expect(texA.destroySpy).not.toHaveBeenCalled();

    leaseA3?.release();
    leaseC.release();

    const stats = cache.getStats();
    expect(stats.hits).toBe(2);
    expect(stats.misses).toBe(1);
    expect(stats.pinnedCount).toBe(0);
  });

  it("destroys redundant incoming texture on concurrent pinned putAndPin() while keeping existing", () => {
    const auditor = createDpbHandleAuditor();
    const cache = new TieredGpuTextureCache(128, auditor);
    const key = makeKey(42);
    const byteSize = 4 * 1280 * 720;

    const existingTex = createMockTexture(1280, 720, "rgba8unorm");
    const redundantTex = createMockTexture(1280, 720, "rgba8unorm");

    auditor.onTextureAllocate(byteSize);
    const lease1 = cache.putAndPin(key, existingTex, 1280, 720, "rgba8unorm");

    auditor.onTextureAllocate(byteSize);
    const lease2 = cache.putAndPin(key, redundantTex, 1280, 720, "rgba8unorm");

    expect(redundantTex.destroySpy).toHaveBeenCalledTimes(1);
    expect(existingTex.destroySpy).not.toHaveBeenCalled();
    expect(lease2.texture).toBe(existingTex);
    expect(cache.getStats().entryCount).toBe(1);
    expect(cache.getStats().usedBytes).toBe(byteSize);

    // Releasing both leases unpins the entry; a third unpinned replacement destroys existingTex
    lease1.release();
    lease2.release();
    expect(cache.getStats().pinnedCount).toBe(0);

    const replacementTex = createMockTexture(1280, 720, "rgba8unorm");
    auditor.onTextureAllocate(byteSize);
    const lease3 = cache.putAndPin(key, replacementTex, 1280, 720, "rgba8unorm");
    expect(existingTex.destroySpy).toHaveBeenCalledTimes(1);
    expect(lease3.texture).toBe(replacementTex);

    lease3.release();
    expect(cache.invalidateAll()).toBe(1);
    expect(replacementTex.destroySpy).toHaveBeenCalledTimes(1);

    const summary = auditor.getSummary();
    expect(summary.allocatedTextures).toBe(3);
    expect(summary.destroyedTextures).toBe(3);
    expect(summary.liveTextures).toBe(0);
    expect(summary.allocatedTextures).toBe(summary.destroyedTextures + summary.liveTextures);
  });

  it("invalidateAll() destroys every texture on device.lost and resets pool accounting", () => {
    const auditor = createDpbHandleAuditor();
    const cache = new TieredGpuTextureCache(128, auditor);
    const tex1 = createMockTexture(640, 360, "rgba8unorm");
    const tex2 = createMockTexture(640, 360, "rgba16float");

    auditor.onTextureAllocate(640 * 360 * 4);
    const lease1 = cache.putAndPin(makeKey(1, "rgba8unorm"), tex1, 640, 360, "rgba8unorm");
    auditor.onTextureAllocate(640 * 360 * 8);
    const lease2 = cache.putAndPin(makeKey(2, "rgba16float"), tex2, 640, 360, "rgba16float");
    lease1.release();
    lease2.release();

    const destroyed = cache.invalidateAll();
    expect(destroyed).toBe(2);
    expect(tex1.destroySpy).toHaveBeenCalledTimes(1);
    expect(tex2.destroySpy).toHaveBeenCalledTimes(1);
    expect(cache.getStats().entryCount).toBe(0);
    expect(cache.getStats().usedBytes).toBe(0);
    expect(auditor.getSummary().liveTextures).toBe(0);
  });
});

describe("DpbHandleAuditor", () => {
  it("makes onFrameOpen idempotent via WeakSet and verifies clean import -> encode -> submit -> close", () => {
    const auditor = createDpbHandleAuditor(1, 10 * 1024 * 1024);
    const frame = createMockFrame(1000);

    auditor.onFrameOpen(frame);
    auditor.onFrameOpen(frame); // idempotent duplicate
    auditor.onExternalTextureImport(frame);
    auditor.onCommandEncode(frame);
    auditor.onQueueSubmit(frame);
    auditor.onFrameClose(frame);

    const nonImportedFrame = createMockFrame(2000);
    auditor.onFrameOpen(nonImportedFrame);
    auditor.onFrameClose(nonImportedFrame);

    auditor.onTextureAllocate(4096);
    auditor.onTextureDestroy(4096);

    const summary = auditor.getSummary();
    expect(summary).toEqual({
      openedFrames: 2,
      closedFrames: 2,
      leakedFrames: 0,
      maxConcurrentOpenFrames: 1,
      submitBeforeCloseViolations: 0,
      peakVramBytes: 4096,
      allocatedTextures: 1,
      destroyedTextures: 1,
      liveTextures: 0,
    });
    expect(() => assertCleanSummary(summary, 1, 10 * 1024 * 1024)).not.toThrow();
  });

  it("flags submitBeforeCloseViolations on early close, out-of-order upload, and double close", () => {
    const auditor = createDpbHandleAuditor();

    // Case 1: close before queue.submit after importExternalTexture
    const earlyCloseFrame = createMockFrame(100);
    auditor.onFrameOpen(earlyCloseFrame);
    auditor.onExternalTextureImport(earlyCloseFrame);
    auditor.onCommandEncode(earlyCloseFrame);
    auditor.onFrameClose(earlyCloseFrame);

    // Case 2: out-of-order encode before import
    const outOfOrderFrame = createMockFrame(200);
    auditor.onFrameOpen(outOfOrderFrame);
    auditor.onCommandEncode(outOfOrderFrame);
    auditor.onExternalTextureImport(outOfOrderFrame);
    auditor.onQueueSubmit(outOfOrderFrame);
    auditor.onFrameClose(outOfOrderFrame);

    // Case 3: double close on an already-closed frame
    auditor.onFrameClose(outOfOrderFrame);

    // Case 4: leaked frame never closed
    const leakedFrame = createMockFrame(300);
    auditor.onFrameOpen(leakedFrame);

    const summary = auditor.getSummary();
    expect(summary.openedFrames).toBe(3);
    expect(summary.closedFrames).toBe(2);
    expect(summary.leakedFrames).toBe(1);
    expect(summary.submitBeforeCloseViolations).toBe(3);
    expect(() => assertCleanSummary(summary)).toThrow();
  });
});
