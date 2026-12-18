import { type EncodedPacket, EncodedPacketSink, type InputVideoTrack } from "mediabunny";
import {
  computeTextureByteSize,
  type DecodeSeekResult,
  type IDecodedFrameHandle,
  type IDpbHandleAuditor,
  type IEncodedPacketChunk,
  type IGpuDevicePort,
  type IGpuFrameUploaderPort,
  type IGpuTextureHandle,
  type IPacketSliceReader,
  type IPacketSliceRequest,
  type ITextureCachePort,
  type ITextureLease,
  type IVideoDecoderPort,
  type TextureCacheKey,
  type VideoDecoderFactory,
} from "./types";

const MICROSECONDS_PER_SECOND = 1_000_000;
const KEYFRAME_SEARCH_EPSILON_SEC = 1e-6;
const REQUIRED_GPU_METHODS = [
  "createTexture",
  "importExternalTexture",
  "createShaderModule",
  "createSampler",
  "createRenderPipeline",
  "createBindGroup",
  "createCommandEncoder",
] as const;

/** Narrow Mediabunny `EncodedPacketSink` port for O(log N) keyframe jumps and cursor stepping. */
export interface IMediabunnyPacketSink {
  getKeyPacket(
    tsSec: number,
    opts?: { readonly verifyKeyPackets?: boolean },
  ): Promise<EncodedPacket | null>;
  getNextPacket(packet: EncodedPacket): Promise<EncodedPacket | null>;
}

/** Mutable per-seek coordination state shared across pipeline stages and synchronous output callbacks. */
export interface SeekState {
  readonly generation: number;
  readonly cacheKey: TextureCacheKey;
  readonly targetIdx: number;
  readonly keyframeIdx: number;
  readonly keyframePtsSec: number;
  readonly matchedPtsFlicks: number;
  readonly startMs: number;
  readonly controller: AbortController;
  readonly promise: Promise<DecodeSeekResult>;
  targetChunkTimestampUs: number | null;
  decodedPacketCount: number;
  settled: boolean;
  onDrainWake: (() => void) | null;
  resolvePromise: (result: DecodeSeekResult) => void;
  rejectPromise: (error: unknown) => void;
  cleanupAbort: (() => void) | null;
}

/** Subscribes an `AbortSignal` to trigger seek abort once and exposes an idempotent unsubscriber. */
export function attachSeekAbortSignal(
  seek: SeekState,
  signal: AbortSignal | undefined,
  onAbort: () => void,
): void {
  if (signal === undefined) return;
  signal.addEventListener("abort", onAbort, { once: true });
  seek.cleanupAbort = () => signal.removeEventListener("abort", onAbort);
}

/** Allocates a fresh deferred `SeekState` for one generation of `seekAtFlicks`. */
export function createSeekState(params: {
  readonly generation: number;
  readonly cacheKey: TextureCacheKey;
  readonly targetIdx: number;
  readonly keyframeIdx: number;
  readonly keyframePtsSec: number;
  readonly matchedPtsFlicks: number;
  readonly startMs: number;
}): SeekState {
  let resolvePromise!: (result: DecodeSeekResult) => void;
  let rejectPromise!: (error: unknown) => void;
  const promise = new Promise<DecodeSeekResult>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    ...params,
    controller: new AbortController(),
    promise,
    targetChunkTimestampUs: null,
    decodedPacketCount: 0,
    settled: false,
    onDrainWake: null,
    resolvePromise,
    rejectPromise,
    cleanupAbort: null,
  };
}

/** Constructs a ready `DecodeSeekResult` from a pinned cache lease. */
export function buildSeekReadyResult(
  lease: ITextureLease,
  cacheKey: TextureCacheKey,
  matchedPtsFlicks: number,
  cacheHit: boolean,
  decodedPacketCount: number,
  seekLatencyMs: number,
): DecodeSeekResult {
  return {
    status: "ready",
    texture: lease.texture,
    cacheKey,
    matchedPtsFlicks,
    cacheHit,
    decodedPacketCount,
    seekLatencyMs: Math.max(0, seekLatencyMs),
    release: lease.release,
  };
}

/** Closes a `VideoFrame` once and forwards `onFrameClose` to the auditor cleanly. */
export function closeDecodedFrameOnce(
  frame: IDecodedFrameHandle,
  auditor: IDpbHandleAuditor | undefined,
  state: { closed: boolean },
): void {
  if (state.closed) return;
  state.closed = true;
  try {
    frame.close();
  } finally {
    auditor?.onFrameClose(frame);
  }
}

/** Performs synchronous DPB-safe frame upload and cache insertion with texture destroy rollback on error. */
export function uploadFrameToCache(params: {
  readonly frame: IDecodedFrameHandle;
  readonly cacheKey: TextureCacheKey;
  readonly fallbackWidthPx: number;
  readonly fallbackHeightPx: number;
  readonly textureCache: ITextureCachePort;
  readonly gpuUploader: IGpuFrameUploaderPort;
  readonly auditor?: IDpbHandleAuditor;
  readonly markFrameClosed: () => void;
}): ITextureLease {
  const { frame, cacheKey, textureCache, gpuUploader, auditor, markFrameClosed } = params;
  const widthPx = frame.displayWidth > 0 ? frame.displayWidth : params.fallbackWidthPx;
  const heightPx = frame.displayHeight > 0 ? frame.displayHeight : params.fallbackHeightPx;
  const actualBytes = computeTextureByteSize(widthPx, heightPx, cacheKey.format);
  textureCache.evictToFit(actualBytes);
  let uploadedTexture: IGpuTextureHandle;
  try {
    uploadedTexture = gpuUploader.uploadVideoFrameToTexture(
      frame,
      widthPx,
      heightPx,
      cacheKey.format,
    );
  } finally {
    markFrameClosed();
  }
  try {
    return textureCache.putAndPin(cacheKey, uploadedTexture, widthPx, heightPx, cacheKey.format);
  } catch (err) {
    try {
      uploadedTexture.destroy();
    } finally {
      auditor?.onTextureDestroy(actualBytes);
    }
    throw err;
  }
}

function fetchNextPacketStep(
  sink: IMediabunnyPacketSink,
  request: IPacketSliceRequest,
  prev: EncodedPacket | null,
): Promise<EncodedPacket | null> {
  if (prev !== null) return sink.getNextPacket(prev);
  if (request.resumeFromCursor !== undefined) {
    return sink.getNextPacket(request.resumeFromCursor as EncodedPacket);
  }
  return sink.getKeyPacket(request.keyframePtsSec + KEYFRAME_SEARCH_EPSILON_SEC, {
    verifyKeyPackets: true,
  });
}

function toEncodedChunk(packet: EncodedPacket, decodeIndex: number): IEncodedPacketChunk {
  return {
    data: packet.data.slice(),
    type: packet.type,
    timestampUs: Math.round(packet.timestamp * MICROSECONDS_PER_SECOND),
    durationUs: Math.round(packet.duration * MICROSECONDS_PER_SECOND),
    decodeIndex,
    cursorToken: packet,
  };
}

/** Creates an O(log N) Mediabunny packet slice reader using `EncodedPacketSink` and `+1e-6 s` keyframe offset. */
export function createMediabunnyPacketSliceReader(
  videoTrack: InputVideoTrack,
  createSink: (track: InputVideoTrack) => IMediabunnyPacketSink = (t) => new EncodedPacketSink(t),
): IPacketSliceReader {
  const sink = createSink(videoTrack);
  return {
    async *readPacketSlice(request, signal) {
      if (!Number.isInteger(request.maxPackets) || request.maxPackets < 0) {
        throw new RangeError(`maxPackets must be non-negative int, got ${request.maxPackets}`);
      }
      let packet: EncodedPacket | null = null;
      for (let offset = 0; offset < request.maxPackets && !signal?.aborted; offset += 1) {
        packet = await fetchNextPacketStep(sink, request, packet);
        if (packet === null || signal?.aborted) return;
        yield toEncodedChunk(packet, request.startDecodeIndex + offset);
      }
    },
  };
}

/** Creates a `VideoDecoderFactory` backed by browser `globalThis.VideoDecoder` and `EncodedVideoChunk`. */
export function createBrowserWebCodecsDecoderFactory(): VideoDecoderFactory {
  return (callbacks) => {
    const DecoderCtor = globalThis.VideoDecoder;
    const ChunkCtor = globalThis.EncodedVideoChunk;
    if (typeof DecoderCtor !== "function" || typeof ChunkCtor !== "function") {
      throw new Error("WebCodecs VideoDecoder is unavailable in this environment.");
    }
    const dec = new DecoderCtor({
      output: (frame) => callbacks.output(frame as unknown as IDecodedFrameHandle),
      error: (err) => callbacks.error(err),
    });
    return {
      get state() {
        return dec.state;
      },
      get decodeQueueSize() {
        return dec.decodeQueueSize;
      },
      configure: (cfg) => dec.configure(cfg as unknown as VideoDecoderConfig),
      decode: (c) =>
        dec.decode(
          new ChunkCtor({
            type: c.type,
            timestamp: c.timestampUs,
            duration: c.durationUs,
            data: c.data,
          }),
        ),
      flush: () => dec.flush(),
      reset: () => dec.reset(),
      close: () => dec.close(),
      addEventListener: (type, listener) => dec.addEventListener(type, listener),
      removeEventListener: (type, listener) => dec.removeEventListener(type, listener),
    };
  };
}

/** Adapts a browser `GPUDevice` (or structural equivalent) to `IGpuDevicePort`. */
export function createBrowserWebGpuDevicePort(device: unknown): IGpuDevicePort {
  const rec =
    typeof device === "object" && device !== null ? (device as Record<string, unknown>) : null;
  if (rec === null) throw new TypeError("GPUDevice must be a non-null object.");
  for (const method of REQUIRED_GPU_METHODS) {
    if (typeof rec[method] !== "function") throw new TypeError(`GPUDevice missing ${method}`);
  }
  const queue = rec.queue as Record<string, unknown> | undefined;
  if (typeof queue !== "object" || queue === null || typeof queue.submit !== "function") {
    throw new TypeError("GPUDevice missing queue.submit");
  }
  const gpu = device as IGpuDevicePort;
  return {
    createTexture: (desc) => gpu.createTexture(desc),
    importExternalTexture: (desc) => gpu.importExternalTexture(desc),
    createShaderModule: (desc) => gpu.createShaderModule(desc),
    createSampler: (desc) => gpu.createSampler(desc),
    createRenderPipeline: (desc) => gpu.createRenderPipeline(desc),
    createBindGroup: (desc) => gpu.createBindGroup(desc),
    createCommandEncoder: () => gpu.createCommandEncoder(),
    queue: { submit: (buffers) => gpu.queue.submit(buffers) },
  };
}

/** Waits for `decodeQueueSize === 0` (plus microtask yield), abort, settlement, or bounded timeout. */
export function waitForDecodeDrain(
  decoder: IVideoDecoderPort,
  seek: SeekState,
  timeoutMs: number,
): Promise<void> {
  const signal = seek.controller.signal;
  if (seek.settled || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      if (timer !== undefined) clearTimeout(timer);
      seek.onDrainWake = null;
      signal.removeEventListener("abort", onWake);
      decoder.removeEventListener?.("dequeue", onDequeue);
      if (err) reject(err);
      else resolve();
    };
    const onWake = () => finish();
    const onDequeue = () => {
      if (decoder.decodeQueueSize === 0) queueMicrotask(onWake);
    };
    seek.onDrainWake = onWake;
    signal.addEventListener("abort", onWake, { once: true });
    if (decoder.decodeQueueSize === 0) {
      queueMicrotask(onWake);
      return;
    }
    timer = setTimeout(
      () => finish(new Error(`VideoDecoder drain timed out after ${timeoutMs}ms.`)),
      timeoutMs,
    );
    decoder.addEventListener?.("dequeue", onDequeue);
  });
}

/** Pulls the next encoded packet chunk from `iter`, cancelling immediately if `seek` settles or aborts. */
export function pullChunkWithAbort(
  iter: AsyncIterator<IEncodedPacketChunk>,
  seek: SeekState,
): Promise<IEncodedPacketChunk | null> {
  const signal = seek.controller.signal;
  if (seek.settled || signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(null);
    signal.addEventListener("abort", onAbort, { once: true });
    iter.next().then(
      (res) => {
        signal.removeEventListener("abort", onAbort);
        resolve(res.done || seek.settled || signal.aborted ? null : res.value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}
