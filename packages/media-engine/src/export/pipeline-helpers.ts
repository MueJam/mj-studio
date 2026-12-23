import { type ExportMuxCoordinator, gateEncoderBackpressure } from "./backpressure";
import {
  AUDIO_ENCODE_QUEUE_LIMIT,
  DEFAULT_AUDIO_SLICE_FRAMES,
  DEFAULT_EXPORT_GOP_FRAMES,
  ExportError,
  type ExportTimelineParams,
  type IAudioExportEncoder,
  type IExportAudioData,
  type IExportMuxOutput,
  type IExportWriteStream,
  type IVideoExportEncoder,
  MAX_EXPORT_FRAMES,
  MIN_EXPORT_SAMPLE_RATE_HZ,
  type StereoPcmChunk,
  VIDEO_ENCODE_QUEUE_LIMIT,
} from "./types";

const MICROSECONDS_PER_SECOND = 1_000_000;

/** Computes exact index-multiplied microsecond timestamp avoiding cumulative frame-rate drift. */
export function frameIndexToTimestampUs(frameIdx: number, fps: number): number {
  return Math.round((frameIdx * MICROSECONDS_PER_SECOND) / fps);
}

/** Computes exact index-multiplied microsecond timestamp for planar audio submissions. */
export function sampleOffsetToTimestampUs(sampleOffset: number, sampleRateHz: number): number {
  return Math.round((sampleOffset * MICROSECONDS_PER_SECOND) / sampleRateHz);
}

function assertValidVideoDimensions(widthPx: number, heightPx: number): void {
  const valid =
    Number.isInteger(widthPx) &&
    Number.isInteger(heightPx) &&
    widthPx >= 2 &&
    heightPx >= 2 &&
    widthPx % 2 === 0 &&
    heightPx % 2 === 0;
  if (!valid) {
    throw new ExportError(
      "INVALID_EXPORT_CONFIG",
      `Export dimensions must be even integers >= 2, got ${widthPx}x${heightPx}.`,
    );
  }
}

export function validateExportParams(params: ExportTimelineParams): {
  readonly pipeline: "webcodecs-mp4" | "webcodecs-webm";
  readonly totalVideoFrames: number;
  readonly gopFrames: number;
  readonly audioSliceFrames: number;
} {
  if (params.exportPipeline === "cloud-render-p1") {
    throw new ExportError(
      "EXPORT_PIPELINE_UNAVAILABLE",
      "Local WebCodecs export unavailable; cloud-render-p1 is deferred to P1.",
    );
  }
  assertValidVideoDimensions(params.widthPx, params.heightPx);
  if (
    !Number.isFinite(params.fps) ||
    params.fps <= 0 ||
    !Number.isFinite(params.durationSec) ||
    params.durationSec <= 0
  ) {
    throw new ExportError(
      "INVALID_EXPORT_CONFIG",
      "Export fps and durationSec must be finite > 0.",
    );
  }
  const totalVideoFrames = Math.max(1, Math.round(params.durationSec * params.fps));
  if (totalVideoFrames > MAX_EXPORT_FRAMES) {
    throw new ExportError(
      "INVALID_EXPORT_CONFIG",
      `Export frame count ${totalVideoFrames} exceeds cap.`,
    );
  }
  const sampleRateHz = params.audioSource?.sampleRateHz ?? 48_000;
  if (!Number.isFinite(sampleRateHz) || sampleRateHz < MIN_EXPORT_SAMPLE_RATE_HZ) {
    throw new ExportError("INVALID_EXPORT_CONFIG", `Invalid audio sampleRateHz ${sampleRateHz}.`);
  }
  return {
    pipeline: params.exportPipeline,
    totalVideoFrames,
    gopFrames: Math.max(1, Math.round(params.gopFrames ?? DEFAULT_EXPORT_GOP_FRAMES)),
    audioSliceFrames: Math.max(
      256,
      Math.round(params.audioSliceFrames ?? DEFAULT_AUDIO_SLICE_FRAMES),
    ),
  };
}

export function createLinkedAbort(callerSignal?: AbortSignal): {
  readonly controller: AbortController;
  readonly abortWith: (err: unknown) => void;
  readonly detach: () => void;
} {
  const controller = new AbortController();
  const abortWith = (err: unknown): void => {
    if (!controller.signal.aborted) {
      controller.abort(
        err instanceof Error ? err : new ExportError("EXPORT_ABORTED", "Export aborted."),
      );
    }
  };
  const onCallerAbort = (): void => {
    abortWith(
      callerSignal?.reason ?? new ExportError("EXPORT_ABORTED", "Export aborted by caller."),
    );
  };
  if (callerSignal !== undefined) {
    if (callerSignal.aborted) onCallerAbort();
    else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }
  return {
    controller,
    abortWith,
    detach: () => callerSignal?.removeEventListener("abort", onCallerAbort),
  };
}

export async function runPreCommitTeardown(state: {
  mux: ExportMuxCoordinator | null;
  output: IExportMuxOutput | null;
  outputFinalized: boolean;
  closeVideoOnce: () => void;
  closeAudioOnce: () => void;
  exportStream: IExportWriteStream;
  streamCommitted: boolean;
}): Promise<void> {
  state.mux?.markAborted();
  if (state.output !== null && !state.outputFinalized) {
    try {
      await state.output.cancel();
    } catch {
      // Never mask root error.
    }
  }
  try {
    state.closeVideoOnce();
    state.closeAudioOnce();
    if (state.mux !== null) await state.mux.awaitPending();
  } catch {
    // Keep stream abort running.
  }
  if (!state.streamCommitted) {
    try {
      await state.exportStream.abort();
    } catch {
      // Never mask root error.
    }
  }
}

export async function* sliceAudioStream(
  chunks: AsyncIterable<StereoPcmChunk>,
  sliceFrames: number,
): AsyncIterable<StereoPcmChunk> {
  for await (const chunk of chunks) {
    for (let offset = 0; offset < chunk.frameCount; offset += sliceFrames) {
      const count = Math.min(sliceFrames, chunk.frameCount - offset);
      yield {
        left: chunk.left.subarray(offset, offset + count),
        right: chunk.right.subarray(offset, offset + count),
        frameCount: count,
        startFrame: chunk.startFrame + offset,
        sampleRateHz: chunk.sampleRateHz,
      };
    }
  }
}

async function encodeSingleVideoFrame(
  params: ExportTimelineParams,
  videoEncoder: IVideoExportEncoder,
  frameIdx: number,
  gopFrames: number,
  signal: AbortSignal,
): Promise<void> {
  // Wait for queue headroom BEFORE allocating/rendering a VideoFrame (0 open DPB handles stalled).
  await gateEncoderBackpressure(videoEncoder, VIDEO_ENCODE_QUEUE_LIMIT, "VideoEncoder", signal);
  const tsUs = frameIndexToTimestampUs(frameIdx, params.fps);
  const nextTsUs = frameIndexToTimestampUs(frameIdx + 1, params.fps);
  const frame = await params.frameRenderer.renderFrameAtIndex(
    frameIdx,
    tsUs,
    Math.max(1, nextTsUs - tsUs),
    signal,
  );
  try {
    videoEncoder.encode(frame, { keyFrame: frameIdx % gopFrames === 0 });
  } finally {
    frame.close();
  }
}

async function encodeSingleAudioSlice(
  audioEncoder: IAudioExportEncoder,
  createAudioData: (
    left: Float32Array,
    right: Float32Array,
    timestampUs: number,
    sampleRateHz: number,
  ) => IExportAudioData,
  slice: StereoPcmChunk,
  audioSampleCursor: number,
  signal: AbortSignal,
): Promise<number> {
  await gateEncoderBackpressure(audioEncoder, AUDIO_ENCODE_QUEUE_LIMIT, "AudioEncoder", signal);
  const tsUs = sampleOffsetToTimestampUs(audioSampleCursor, slice.sampleRateHz);
  const audioData = createAudioData(slice.left, slice.right, tsUs, slice.sampleRateHz);
  try {
    audioEncoder.encode(audioData);
    return audioSampleCursor + slice.frameCount;
  } finally {
    audioData.close();
  }
}

export async function runInterleavedEncodeLoop(ctx: {
  readonly params: ExportTimelineParams;
  readonly totalVideoFrames: number;
  readonly gopFrames: number;
  readonly videoEncoder: IVideoExportEncoder;
  readonly audioEncoder: IAudioExportEncoder | null;
  readonly audioSlices: AsyncIterator<StereoPcmChunk> | null;
  readonly createAudioData: (
    left: Float32Array,
    right: Float32Array,
    timestampUs: number,
    sampleRateHz: number,
  ) => IExportAudioData;
  readonly mux: ExportMuxCoordinator;
  readonly signal: AbortSignal;
  readonly startMs: number;
}): Promise<number> {
  let cursor = 0;
  let pending: StereoPcmChunk | null = null;
  const nextSlice = async (): Promise<void> => {
    if (ctx.audioSlices === null || ctx.audioEncoder === null) return;
    const step = await ctx.audioSlices.next();
    pending = step.done ? null : step.value;
  };
  const throwIfAborted = (): void => {
    if (!ctx.signal.aborted) return;
    throw ctx.signal.reason instanceof Error
      ? ctx.signal.reason
      : new ExportError("EXPORT_ABORTED", "Export aborted during encoding.");
  };
  const drainAudioUpTo = async (maxTsUs: number): Promise<void> => {
    while (pending !== null && ctx.audioEncoder !== null) {
      throwIfAborted();
      ctx.mux.assertNoMuxError();
      if (sampleOffsetToTimestampUs(cursor, pending.sampleRateHz) > maxTsUs) break;
      cursor = await encodeSingleAudioSlice(
        ctx.audioEncoder,
        ctx.createAudioData,
        pending,
        cursor,
        ctx.signal,
      );
      await nextSlice();
    }
  };

  try {
    await nextSlice();
    for (let frameIdx = 0; frameIdx < ctx.totalVideoFrames; frameIdx += 1) {
      throwIfAborted();
      ctx.mux.assertNoMuxError();
      await drainAudioUpTo(frameIndexToTimestampUs(frameIdx, ctx.params.fps));
      await encodeSingleVideoFrame(
        ctx.params,
        ctx.videoEncoder,
        frameIdx,
        ctx.gopFrames,
        ctx.signal,
      );
      ctx.params.onProgress?.({
        phase: "render_and_encode",
        fraction: (frameIdx + 1) / ctx.totalVideoFrames,
        framesEncoded: frameIdx + 1,
        totalFrames: ctx.totalVideoFrames,
        elapsedMs: performance.now() - ctx.startMs,
      });
    }
    await drainAudioUpTo(Number.POSITIVE_INFINITY);
    return cursor;
  } finally {
    if (ctx.audioSlices?.return !== undefined) {
      try {
        await ctx.audioSlices.return();
      } catch {
        // Never mask root abort/encoder/mux errors during generator teardown.
      }
    }
  }
}
