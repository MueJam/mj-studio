import { describe, expect, it, vi } from "vitest";
import {
  clampProxyGopFrames,
  computeProxyDimensionsPx,
  shouldGenerateProxy,
  waitForEncoderDequeue,
} from "../../src/ingest/proxy-transcoder";
import type { IngestVideoMetadata, IVideoProxyEncoder } from "../../src/ingest/types";

function makeMetadata(overrides: Partial<IngestVideoMetadata> = {}): IngestVideoMetadata {
  return {
    codedWidthPx: 1920,
    codedHeightPx: 1080,
    rotationDeg: 0,
    isFlippedHorizontal: false,
    pixelAspectRatio: { num: 1, den: 1 },
    masterWidthPx: 1920,
    masterHeightPx: 1080,
    durationFlicks: 705_600_000,
    videoCodec: "h264",
    maxGopFrames: 30,
    isVfr: false,
    isHdr10Bit: false,
    ...overrides,
  };
}

function createDequeueMockEncoder() {
  const dequeueListeners = new Set<() => void>();
  const encoder: IVideoProxyEncoder = {
    encodeQueueSize: 0,
    encode() {},
    async flush() {},
    close() {},
    addEventListener(_type, listener) {
      dequeueListeners.add(listener);
    },
    removeEventListener(_type, listener) {
      dequeueListeners.delete(listener);
    },
  };
  return {
    encoder,
    emitDequeue: (): void => {
      for (const listener of [...dequeueListeners]) listener();
    },
    getListenerCount: (): number => dequeueListeners.size,
  };
}

describe("shouldGenerateProxy", () => {
  it("returns false for null metadata and standard <=1080p GOP<=60 in either orientation", () => {
    expect(shouldGenerateProxy(null)).toBe(false);
    expect(
      shouldGenerateProxy(
        makeMetadata({ masterWidthPx: 1920, masterHeightPx: 1080, maxGopFrames: 60 }),
      ),
    ).toBe(false);
    expect(
      shouldGenerateProxy(
        makeMetadata({ masterWidthPx: 1080, masterHeightPx: 1920, maxGopFrames: 60 }),
      ),
    ).toBe(false);
  });

  it("returns true when GOP > 60 or dimensions exceed 1920x1080 bounds", () => {
    expect(shouldGenerateProxy(makeMetadata({ maxGopFrames: 61 }))).toBe(true);
    expect(
      shouldGenerateProxy(
        makeMetadata({ masterWidthPx: 3840, masterHeightPx: 2160, maxGopFrames: 24 }),
      ),
    ).toBe(true);
    expect(
      shouldGenerateProxy(
        makeMetadata({ masterWidthPx: 2160, masterHeightPx: 3840, maxGopFrames: 24 }),
      ),
    ).toBe(true);
    expect(
      shouldGenerateProxy(
        makeMetadata({ masterWidthPx: 1920, masterHeightPx: 1200, maxGopFrames: 24 }),
      ),
    ).toBe(true);
  });
});

describe("computeProxyDimensionsPx", () => {
  it("scales landscape, portrait, and square masters down to even >= 2 dimensions", () => {
    expect(computeProxyDimensionsPx(1920, 1080)).toEqual({ widthPx: 1280, heightPx: 720 });
    expect(computeProxyDimensionsPx(1080, 1920)).toEqual({ widthPx: 720, heightPx: 1280 });
    expect(computeProxyDimensionsPx(2160, 3840)).toEqual({ widthPx: 720, heightPx: 1280 });
    expect(computeProxyDimensionsPx(1080, 1080)).toEqual({ widthPx: 720, heightPx: 720 });
  });

  it("never upscales below target bounds and clamps odd/tiny dimensions to even >= 2", () => {
    expect(computeProxyDimensionsPx(640, 360)).toEqual({ widthPx: 640, heightPx: 360 });
    expect(computeProxyDimensionsPx(4096, 2160)).toEqual({ widthPx: 1280, heightPx: 674 });
    expect(computeProxyDimensionsPx(1, 1)).toEqual({ widthPx: 2, heightPx: 2 });
  });
});

describe("clampProxyGopFrames", () => {
  it("defaults to 24 and clamps to [15, 30]", () => {
    expect(clampProxyGopFrames()).toBe(24);
    expect(clampProxyGopFrames(Number.NaN)).toBe(24);
    expect(clampProxyGopFrames(8)).toBe(15);
    expect(clampProxyGopFrames(20)).toBe(20);
    expect(clampProxyGopFrames(90)).toBe(30);
  });
});

describe("waitForEncoderDequeue", () => {
  it("rejects immediately with AbortError if signal is already aborted", async () => {
    const { encoder, getListenerCount } = createDequeueMockEncoder();
    const controller = new AbortController();
    controller.abort();

    await expect(waitForEncoderDequeue(encoder, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(getListenerCount()).toBe(0);
  });

  it("resolves on dequeue and cleans up both listeners", async () => {
    const { encoder, emitDequeue, getListenerCount } = createDequeueMockEncoder();
    const controller = new AbortController();
    const removeAbortSpy = vi.spyOn(controller.signal, "removeEventListener");

    const promise = waitForEncoderDequeue(encoder, controller.signal);
    expect(getListenerCount()).toBe(1);
    emitDequeue();

    await expect(promise).resolves.toBeUndefined();
    expect(getListenerCount()).toBe(0);
    expect(removeAbortSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects on abort and cleans up both listeners", async () => {
    const { encoder, getListenerCount } = createDequeueMockEncoder();
    const controller = new AbortController();
    const removeAbortSpy = vi.spyOn(controller.signal, "removeEventListener");

    const promise = waitForEncoderDequeue(encoder, controller.signal);
    expect(getListenerCount()).toBe(1);
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(getListenerCount()).toBe(0);
    expect(removeAbortSpy).toHaveBeenCalledTimes(1);
  });
});
