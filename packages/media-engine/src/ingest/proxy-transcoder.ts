import type {
  GenerateProxyParams,
  IDecodedVideoFrame,
  IEncodedVideoChunkPacket,
  IngestVideoMetadata,
  IProxyMuxOutput,
  IProxyWriteStream,
  IVideoProxyEncoder,
  ProxySkipReason,
  ProxyTranscodeResult,
} from "./types";

const MAX_NON_PROXY_LONG_EDGE_PX = 1920;
const MAX_NON_PROXY_SHORT_EDGE_PX = 1080;
const MAX_NON_PROXY_GOP_FRAMES = 60;
const DEFAULT_PROXY_SHORT_EDGE_PX = 720;
const DEFAULT_PROXY_LONG_EDGE_PX = 1280;
const MIN_PROXY_DIMENSION_PX = 2;
const DEFAULT_PROXY_GOP_FRAMES = 24;
const MIN_PROXY_GOP_FRAMES = 15;
const MAX_PROXY_GOP_FRAMES = 30;
const DEFAULT_PROXY_BITRATE_BPS = 2_500_000;
const DEFAULT_ENCODE_QUEUE_LIMIT = 6;
const DEFAULT_MAX_PROXY_FRAMES = 1_000_000;
const MAX_DEQUEUE_WAITS_PER_FRAME = 10_000;

function createAbortError(): Error {
  return typeof DOMException === "function"
    ? new DOMException("Proxy transcode aborted", "AbortError")
    : Object.assign(new Error("Proxy transcode aborted"), { name: "AbortError" });
}

function isAbortError(error: unknown): boolean {
  const isDomAbort = typeof DOMException === "function" && error instanceof DOMException;
  return (isDomAbort || error instanceof Error) && error.name === "AbortError";
}

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number.`);
  }
}

/**
 * Returns `true` when source media exceeds 1080p bounds in either orientation
 * or uses a long GOP (`> 60` frames) requiring a short-GOP 720p H.264 proxy.
 */
export function shouldGenerateProxy(metadata: IngestVideoMetadata | null): boolean {
  if (metadata === null) return false;
  const longEdgePx = Math.max(metadata.masterWidthPx, metadata.masterHeightPx);
  const shortEdgePx = Math.min(metadata.masterWidthPx, metadata.masterHeightPx);
  return (
    metadata.maxGopFrames > MAX_NON_PROXY_GOP_FRAMES ||
    longEdgePx > MAX_NON_PROXY_LONG_EDGE_PX ||
    shortEdgePx > MAX_NON_PROXY_SHORT_EDGE_PX
  );
}

/**
 * Computes orientation-agnostic scaled proxy dimensions clamped down to even integers `>= 2`
 * without upscaling sources already within bounds.
 */
export function computeProxyDimensionsPx(
  masterWidthPx: number,
  masterHeightPx: number,
  maxShortEdgePx = DEFAULT_PROXY_SHORT_EDGE_PX,
  maxLongEdgePx = DEFAULT_PROXY_LONG_EDGE_PX,
): { readonly widthPx: number; readonly heightPx: number } {
  assertPositiveFinite(masterWidthPx, "masterWidthPx");
  assertPositiveFinite(masterHeightPx, "masterHeightPx");
  assertPositiveFinite(maxShortEdgePx, "maxShortEdgePx");
  assertPositiveFinite(maxLongEdgePx, "maxLongEdgePx");

  const scaleFactor = Math.min(
    1,
    maxShortEdgePx / Math.min(masterWidthPx, masterHeightPx),
    maxLongEdgePx / Math.max(masterWidthPx, masterHeightPx),
  );
  const clampEvenPx = (dimPx: number): number =>
    Math.max(MIN_PROXY_DIMENSION_PX, Math.floor((dimPx * scaleFactor) / 2) * 2);

  return { widthPx: clampEvenPx(masterWidthPx), heightPx: clampEvenPx(masterHeightPx) };
}

/** Clamps target proxy keyframe interval into `[15, 30]` frames (default `24`). */
export function clampProxyGopFrames(rawGopFrames?: number): number {
  if (rawGopFrames === undefined || !Number.isFinite(rawGopFrames)) {
    return DEFAULT_PROXY_GOP_FRAMES;
  }
  return Math.min(MAX_PROXY_GOP_FRAMES, Math.max(MIN_PROXY_GOP_FRAMES, Math.round(rawGopFrames)));
}

/**
 * Waits for a `VideoEncoder` `"dequeue"` event or rejects immediately with `AbortError`
 * if `signal` aborts, removing both event listeners unconditionally in `finally`.
 */
export async function waitForEncoderDequeue(
  encoder: IVideoProxyEncoder,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw createAbortError();
  let onDequeue = (): void => {};
  let onAbort = (): void => {};
  try {
    await new Promise<void>((resolve, reject) => {
      onDequeue = (): void => resolve();
      onAbort = (): void => reject(createAbortError());
      encoder.addEventListener("dequeue", onDequeue);
      signal?.addEventListener("abort", onAbort);
    });
  } finally {
    encoder.removeEventListener("dequeue", onDequeue);
    signal?.removeEventListener("abort", onAbort);
  }
}

async function checkProxyPreconditions(
  params: GenerateProxyParams,
): Promise<ProxySkipReason | null> {
  if (!shouldGenerateProxy(params.metadata)) return "not-needed";
  if (await params.blobStore.hasProxy(params.assetSha256)) return "already-cached";
  if (params.proxyIngest !== "local-720p-h264") return "encoder-unavailable";
  if (params.signal?.aborted) return "aborted";
  return null;
}

interface JobRunConfig {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly gopFrames: number;
  readonly bitrateBps: number;
  readonly encodeQueueLimit: number;
  readonly maxFrames: number;
  readonly yieldEventLoop: () => Promise<void>;
}

function buildJobConfig(metadata: IngestVideoMetadata, params: GenerateProxyParams): JobRunConfig {
  const dims = computeProxyDimensionsPx(
    metadata.masterWidthPx,
    metadata.masterHeightPx,
    params.config?.maxShortEdgePx,
    params.config?.maxLongEdgePx,
  );
  return {
    ...dims,
    gopFrames: clampProxyGopFrames(params.config?.targetGopFrames),
    bitrateBps: params.config?.bitrateBps ?? DEFAULT_PROXY_BITRATE_BPS,
    encodeQueueLimit: params.config?.encodeQueueLimit ?? DEFAULT_ENCODE_QUEUE_LIMIT,
    maxFrames: params.config?.maxFrames ?? DEFAULT_MAX_PROXY_FRAMES,
    yieldEventLoop: params.yieldEventLoop ?? (() => new Promise<void>((r) => setTimeout(r, 0))),
  };
}

async function encodeSingleFrame(
  frame: IDecodedVideoFrame,
  frameIdx: number,
  encoder: IVideoProxyEncoder,
  job: JobRunConfig,
  assertNoMuxError: () => void,
  signal?: AbortSignal,
): Promise<void> {
  try {
    if (signal?.aborted) throw createAbortError();
    assertNoMuxError();
    let waitCount = 0;
    while (encoder.encodeQueueSize > job.encodeQueueLimit) {
      if (waitCount >= MAX_DEQUEUE_WAITS_PER_FRAME) {
        throw new Error("VideoEncoder backpressure dequeue wait limit exceeded.");
      }
      waitCount += 1;
      await waitForEncoderDequeue(encoder, signal);
    }
    encoder.encode(frame, { keyFrame: frameIdx % job.gopFrames === 0 });
  } finally {
    frame.close();
  }
}

function createMuxCoordinator(output: IProxyMuxOutput) {
  let muxError: unknown = null;
  let muxQueue: Promise<void> = Promise.resolve();
  let byteLength = 0;
  return {
    onEncodedChunk(chunk: IEncodedVideoChunkPacket, meta?: Record<string, unknown>): Promise<void> {
      byteLength += chunk.byteLength;
      const nextWrite = muxQueue.then(async () => {
        if (muxError === null) await output.addEncodedVideoPacket(chunk, meta);
      });
      muxQueue = nextWrite.catch((err) => {
        if (muxError === null) muxError = err;
      });
      return nextWrite;
    },
    assertNoMuxError: (): void => {
      if (muxError !== null) throw muxError;
    },
    awaitPending: () => muxQueue,
    getWrittenByteLength: () => byteLength,
  };
}

async function cleanupFailedProxy(
  output: IProxyMuxOutput,
  closeEncoderOnce: () => void,
  mux: ReturnType<typeof createMuxCoordinator>,
  proxyStream: IProxyWriteStream,
): Promise<void> {
  try {
    await output.cancel();
  } catch {
    // Keep cleanup progressing so encoder and stream locks are always released.
  }
  try {
    closeEncoderOnce();
    await mux.awaitPending();
  } finally {
    await proxyStream.abort();
  }
}

async function runProxyEncodeAndCommit(
  params: GenerateProxyParams,
  metadata: IngestVideoMetadata,
  job: JobRunConfig,
  proxyStream: IProxyWriteStream,
  encoder: IVideoProxyEncoder,
  output: IProxyMuxOutput,
  mux: ReturnType<typeof createMuxCoordinator>,
): Promise<ProxyTranscodeResult> {
  await output.start();
  let frameCount = 0;
  const frames = params.backend.openDecodedFrames(
    params.source,
    job.widthPx,
    job.heightPx,
    metadata,
    params.signal,
  );
  for await (const frame of frames) {
    if (frameCount >= job.maxFrames) {
      frame.close();
      break;
    }
    await encodeSingleFrame(frame, frameCount, encoder, job, mux.assertNoMuxError, params.signal);
    frameCount += 1;
    if (frameCount % job.gopFrames === 0) await job.yieldEventLoop();
  }
  if (params.signal?.aborted) throw createAbortError();
  await encoder.flush();
  await mux.awaitPending();
  mux.assertNoMuxError();
  if (params.signal?.aborted) throw createAbortError();
  await output.finalize();
  await proxyStream.commit();
  return {
    status: "written",
    byteLength: mux.getWrittenByteLength(),
    frameCount,
    widthPx: job.widthPx,
    heightPx: job.heightPx,
    gopFrames: job.gopFrames,
    proxyRotationDeg: 0,
  };
}

/**
 * Generates a throttled, upright-baked short-GOP 720p H.264 OPFS proxy (`REQ-MED-07`)
 * with bounded `encodeQueueSize` backpressure, GOP-boundary event-loop yields, and
 * deterministic cleanup ordering (`output.cancel()` -> `encoder.close()` -> `proxyStream.abort()`).
 */
export async function generateShortGopProxy(
  params: GenerateProxyParams,
): Promise<ProxyTranscodeResult> {
  const skipReason = await checkProxyPreconditions(params);
  if (skipReason !== null || params.metadata === null) {
    return { status: "skipped", reason: skipReason ?? "not-needed" };
  }

  const job = buildJobConfig(params.metadata, params);
  const proxyStream = await params.blobStore.openProxyStream(params.assetSha256);
  if (params.signal?.aborted) {
    await proxyStream.abort();
    return { status: "skipped", reason: "aborted" };
  }

  const { encoder, output, connectOnEncodedChunk } = params.backend.createOutputAndEncoder({
    widthPx: job.widthPx,
    heightPx: job.heightPx,
    bitrateBps: job.bitrateBps,
    proxyStream,
  });
  let isEncoderClosed = false;
  const closeEncoderOnce = (): void => {
    if (!isEncoderClosed) {
      isEncoderClosed = true;
      encoder.close();
    }
  };
  const mux = createMuxCoordinator(output);
  connectOnEncodedChunk(mux.onEncodedChunk);

  try {
    return await runProxyEncodeAndCommit(
      params,
      params.metadata,
      job,
      proxyStream,
      encoder,
      output,
      mux,
    );
  } catch (error) {
    await cleanupFailedProxy(output, closeEncoderOnce, mux, proxyStream);
    if (params.signal?.aborted || isAbortError(error)) {
      return { status: "skipped", reason: "aborted" };
    }
    throw error;
  } finally {
    closeEncoderOnce();
  }
}
