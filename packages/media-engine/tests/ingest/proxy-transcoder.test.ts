import { afterEach, describe, expect, it, vi } from "vitest";
import { generateShortGopProxy } from "../../src/ingest/proxy-transcoder";
import type {
  IDecodedVideoFrame,
  IEncodedVideoChunkPacket,
  IIngestBlobStore,
  IngestVideoMetadata,
  IProxyMuxOutput,
  IProxyTranscodeBackend,
  IProxyWriteStream,
  IVideoProxyEncoder,
  ProxyStreamChunk,
} from "../../src/ingest/types";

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

interface MockFrame extends IDecodedVideoFrame {
  closed: boolean;
}

function makeFrames(count: number): MockFrame[] {
  return Array.from({ length: count }, (_, idx) => {
    const frame: MockFrame = {
      timestamp: idx * 33_333,
      duration: 33_333,
      displayWidth: 720,
      displayHeight: 1280,
      closed: false,
      close() {
        frame.closed = true;
      },
    };
    return frame;
  });
}

function createMockProxyStream(callLog: string[]): IProxyWriteStream {
  return {
    writable: new WritableStream<ProxyStreamChunk>(),
    async commit() {
      callLog.push("proxyStream.commit");
    },
    async abort() {
      callLog.push("proxyStream.abort");
    },
  };
}

function createMockBlobStore(
  callLog: string[],
  options: { readonly cached?: boolean } = {},
): IIngestBlobStore {
  return {
    async hasProxy() {
      callLog.push("blobStore.hasProxy");
      return options.cached ?? false;
    },
    async openProxyStream() {
      callLog.push("blobStore.openProxyStream");
      return createMockProxyStream(callLog);
    },
    async writePeaks() {
      throw new Error("Unexpected writePeaks call");
    },
  };
}

interface MockEncoderControls {
  readonly encoder: IVideoProxyEncoder;
  setQueueSize(size: number): void;
  emitDequeue(): void;
  getListenerCount(): number;
}

function createMockEncoder(
  callLog: string[],
  options: {
    readonly encodeQueueSize?: number;
    readonly encodeCalls?: Array<{ readonly keyFrame: boolean | undefined }>;
    readonly onEncode?: (frameIndex: number) => void;
    readonly getOnChunk?: () =>
      | ((chunk: IEncodedVideoChunkPacket, meta?: Record<string, unknown>) => Promise<void>)
      | null;
  } = {},
): MockEncoderControls {
  let queueSize = options.encodeQueueSize ?? 0;
  let encodedIndex = 0;
  const dequeueListeners = new Set<() => void>();

  const encoder: IVideoProxyEncoder = {
    get encodeQueueSize() {
      return queueSize;
    },
    encode(_frame, encodeOptions) {
      callLog.push(`encoder.encode:${encodedIndex}`);
      options.encodeCalls?.push({ keyFrame: encodeOptions?.keyFrame });
      options.onEncode?.(encodedIndex);
      const onChunk = options.getOnChunk?.();
      if (onChunk) {
        const packetBytes = new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x65, encodedIndex]);
        const chunk: IEncodedVideoChunkPacket = {
          byteLength: packetBytes.byteLength,
          timestamp: encodedIndex * 33_333,
          duration: 33_333,
          type: encodeOptions?.keyFrame ? "key" : "delta",
          copyTo(dest) {
            dest.set(packetBytes);
          },
        };
        void onChunk(chunk, undefined);
      }
      encodedIndex += 1;
    },
    async flush() {
      callLog.push("encoder.flush");
    },
    close() {
      callLog.push("encoder.close");
    },
    addEventListener(_type, listener) {
      dequeueListeners.add(listener);
    },
    removeEventListener(_type, listener) {
      dequeueListeners.delete(listener);
    },
  };

  return {
    encoder,
    setQueueSize(size) {
      queueSize = size;
    },
    emitDequeue() {
      for (const listener of [...dequeueListeners]) {
        listener();
      }
    },
    getListenerCount() {
      return dequeueListeners.size;
    },
  };
}

function createMockBackend(
  frames: readonly MockFrame[],
  callLog: string[],
  encoderOptions: {
    readonly encodeQueueSize?: number;
    readonly encodeCalls?: Array<{ readonly keyFrame: boolean | undefined }>;
    readonly onEncode?: (frameIndex: number) => void;
    readonly captureDimensions?: Array<{ readonly widthPx: number; readonly heightPx: number }>;
  } = {},
): { readonly backend: IProxyTranscodeBackend; readonly encoderControls: MockEncoderControls } {
  let onChunkHandler:
    | ((chunk: IEncodedVideoChunkPacket, meta?: Record<string, unknown>) => Promise<void>)
    | null = null;

  const encoderControls = createMockEncoder(callLog, {
    ...encoderOptions,
    getOnChunk: () => onChunkHandler,
  });

  const output: IProxyMuxOutput = {
    async start() {
      callLog.push("output.start");
    },
    async addEncodedVideoPacket() {
      callLog.push("output.addEncodedVideoPacket");
    },
    async finalize() {
      callLog.push("output.finalize");
    },
    async cancel() {
      callLog.push("output.cancel");
    },
  };

  const backend: IProxyTranscodeBackend = {
    async *openDecodedFrames() {
      for (const frame of frames) {
        yield frame;
      }
    },
    createOutputAndEncoder(params) {
      encoderOptions.captureDimensions?.push({
        widthPx: params.widthPx,
        heightPx: params.heightPx,
      });
      return {
        encoder: encoderControls.encoder,
        output,
        connectOnEncodedChunk(onChunk) {
          onChunkHandler = onChunk;
        },
      };
    },
  };

  return { backend, encoderControls };
}

describe("generateShortGopProxy", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("skips vertical 1080x1920 GOP <= 60 as not-needed", async () => {
    const callLog: string[] = [];
    const { backend } = createMockBackend([], callLog);
    const result = await generateShortGopProxy({
      assetSha256: "abc",
      source: new Blob([]),
      metadata: makeMetadata({ masterWidthPx: 1080, masterHeightPx: 1920, maxGopFrames: 60 }),
      proxyIngest: "local-720p-h264",
      blobStore: createMockBlobStore(callLog),
      backend,
    });

    expect(result).toEqual({ status: "skipped", reason: "not-needed" });
    expect(callLog).toEqual([]);
  });

  it("skips when proxy is already cached in blobStore", async () => {
    const callLog: string[] = [];
    const { backend } = createMockBackend([], callLog);
    const result = await generateShortGopProxy({
      assetSha256: "abc",
      source: new Blob([]),
      metadata: makeMetadata({ masterWidthPx: 2160, masterHeightPx: 3840 }),
      proxyIngest: "local-720p-h264",
      blobStore: createMockBlobStore(callLog, { cached: true }),
      backend,
    });

    expect(result).toEqual({ status: "skipped", reason: "already-cached" });
    expect(callLog).toEqual(["blobStore.hasProxy"]);
  });

  it("skips when proxyIngest is not local-720p-h264", async () => {
    const callLog: string[] = [];
    const { backend } = createMockBackend([], callLog);
    const result = await generateShortGopProxy({
      assetSha256: "abc",
      source: new Blob([]),
      metadata: makeMetadata({ masterWidthPx: 2160, masterHeightPx: 3840 }),
      proxyIngest: "skip-or-cloud",
      blobStore: createMockBlobStore(callLog),
      backend,
    });

    expect(result).toEqual({ status: "skipped", reason: "encoder-unavailable" });
    expect(callLog).toEqual(["blobStore.hasProxy"]);
  });

  it("transcodes 2160x3840 -> 720x1280, yields at GOP boundaries, closes frames, and commits after finalize", async () => {
    const callLog: string[] = [];
    const frames = makeFrames(30);
    const encodeCalls: Array<{ readonly keyFrame: boolean | undefined }> = [];
    const dimensions: Array<{ readonly widthPx: number; readonly heightPx: number }> = [];
    const { backend } = createMockBackend(frames, callLog, {
      encodeCalls,
      captureDimensions: dimensions,
    });
    const yieldEventLoop = vi.fn(async () => {
      callLog.push("yieldEventLoop");
    });

    const result = await generateShortGopProxy({
      assetSha256: "sha-4k",
      source: new Blob([]),
      metadata: makeMetadata({ masterWidthPx: 2160, masterHeightPx: 3840, maxGopFrames: 120 }),
      proxyIngest: "local-720p-h264",
      blobStore: createMockBlobStore(callLog),
      backend,
      config: { targetGopFrames: 15 },
      yieldEventLoop,
    });

    expect(dimensions).toEqual([{ widthPx: 720, heightPx: 1280 }]);
    expect(result).toEqual({
      status: "written",
      byteLength: 30 * 6,
      frameCount: 30,
      widthPx: 720,
      heightPx: 1280,
      gopFrames: 15,
      proxyRotationDeg: 0,
    });
    expect(encodeCalls.map((c) => c.keyFrame)).toEqual(
      Array.from({ length: 30 }, (_, idx) => idx % 15 === 0),
    );
    expect(yieldEventLoop).toHaveBeenCalledTimes(2);
    expect(frames.every((f) => f.closed)).toBe(true);

    const flushIdx = callLog.indexOf("encoder.flush");
    const finalizeIdx = callLog.indexOf("output.finalize");
    const commitIdx = callLog.indexOf("proxyStream.commit");
    const closeIdx = callLog.indexOf("encoder.close");
    expect(flushIdx).toBeGreaterThan(-1);
    expect(finalizeIdx).toBeGreaterThan(flushIdx);
    expect(commitIdx).toBeGreaterThan(finalizeIdx);
    expect(closeIdx).toBeGreaterThan(finalizeIdx);
  });

  it("closes DPB frame on encode throw and runs output.cancel + encoder.close before proxyStream.abort", async () => {
    const callLog: string[] = [];
    const frames = makeFrames(3);
    const { backend } = createMockBackend(frames, callLog, {
      onEncode(frameIndex) {
        if (frameIndex === 1) {
          throw new Error("Hardware encode fault");
        }
      },
    });

    await expect(
      generateShortGopProxy({
        assetSha256: "sha-err",
        source: new Blob([]),
        metadata: makeMetadata({ masterWidthPx: 3840, masterHeightPx: 2160 }),
        proxyIngest: "local-720p-h264",
        blobStore: createMockBlobStore(callLog),
        backend,
      }),
    ).rejects.toThrow("Hardware encode fault");

    expect(frames[0]?.closed).toBe(true);
    expect(frames[1]?.closed).toBe(true);
    expect(frames[2]?.closed).toBe(false);

    const cancelIdx = callLog.indexOf("output.cancel");
    const closeIdx = callLog.indexOf("encoder.close");
    const abortIdx = callLog.indexOf("proxyStream.abort");
    expect(cancelIdx).toBeGreaterThan(-1);
    expect(closeIdx).toBeGreaterThan(-1);
    expect(abortIdx).toBeGreaterThan(cancelIdx);
    expect(abortIdx).toBeGreaterThan(closeIdx);
    expect(callLog).not.toContain("proxyStream.commit");
  });

  it("handles abort while awaiting encodeQueueSize > 6 dequeue with cancel + close before stream abort", async () => {
    const callLog: string[] = [];
    const frames = makeFrames(2);
    const controller = new AbortController();
    const { backend, encoderControls } = createMockBackend(frames, callLog, {
      encodeQueueSize: 7,
    });

    const transcodePromise = generateShortGopProxy({
      assetSha256: "sha-abort",
      source: new Blob([]),
      metadata: makeMetadata({ masterWidthPx: 3840, masterHeightPx: 2160 }),
      proxyIngest: "local-720p-h264",
      blobStore: createMockBlobStore(callLog),
      backend,
      signal: controller.signal,
    });

    await vi.waitFor(() => {
      expect(encoderControls.getListenerCount()).toBe(1);
    });
    controller.abort();

    const result = await transcodePromise;
    expect(result).toEqual({ status: "skipped", reason: "aborted" });
    expect(encoderControls.getListenerCount()).toBe(0);
    expect(frames[0]?.closed).toBe(true);

    const cancelIdx = callLog.indexOf("output.cancel");
    const closeIdx = callLog.indexOf("encoder.close");
    const abortIdx = callLog.indexOf("proxyStream.abort");
    expect(cancelIdx).toBeGreaterThan(-1);
    expect(closeIdx).toBeGreaterThan(-1);
    expect(abortIdx).toBeGreaterThan(cancelIdx);
    expect(abortIdx).toBeGreaterThan(closeIdx);
    expect(callLog).not.toContain("proxyStream.commit");
  });
});
