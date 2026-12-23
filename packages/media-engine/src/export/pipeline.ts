import { type AudioPass1Result, runAudioPass1, streamMasteredAudioPass2 } from "./audio-master";
import { createExportMuxCoordinator, type ExportMuxCoordinator } from "./backpressure";
import { createMediabunnyExportBackend } from "./mediabunny-backend";
import {
  createLinkedAbort,
  frameIndexToTimestampUs,
  runInterleavedEncodeLoop,
  runPreCommitTeardown,
  sampleOffsetToTimestampUs,
  sliceAudioStream,
  validateExportParams,
} from "./pipeline-helpers";
import { createMediabunnyPostMuxValidator } from "./post-mux-validator";
import {
  DEFAULT_EXPORT_AUDIO_BITRATE_BPS,
  DEFAULT_EXPORT_VIDEO_BITRATE_BPS,
  DEFAULT_MIN_LUMA_VARIANCE,
  DEFAULT_SAMPLE_RATE_HZ,
  type ExportContainerExt,
  type ExportTimelineParams,
  type ExportTimelineResult,
  type IAudioExportEncoder,
  type IExportMuxOutput,
  type IVideoExportEncoder,
} from "./types";

export { frameIndexToTimestampUs, sampleOffsetToTimestampUs };

function makeOnceCloser(getEnc: () => { close(): void } | null): () => void {
  let closed = false;
  return () => {
    const enc = getEnc();
    if (!closed && enc !== null) {
      closed = true;
      enc.close();
    }
  };
}

async function runPostCommitValidation(
  params: ExportTimelineParams,
  containerExt: ExportContainerExt,
  totalVideoFrames: number,
  hasAudio: boolean,
  startMs: number,
) {
  if (params.readExportBlob === undefined) return null;
  params.onProgress?.({
    phase: "validate",
    fraction: 1,
    framesEncoded: totalVideoFrames,
    totalFrames: totalVideoFrames,
    elapsedMs: performance.now() - startMs,
  });
  const validator = params.postMuxValidator ?? createMediabunnyPostMuxValidator();
  try {
    const blob = await params.readExportBlob(params.exportId, containerExt);
    return await validator.validate({
      blob,
      expected: {
        widthPx: params.widthPx,
        heightPx: params.heightPx,
        fps: params.fps,
        durationSec: params.durationSec,
        hasAudio,
      },
      requireNonBlankLuma: params.requireNonBlankLuma ?? true,
      minLumaVariance: params.minLumaVariance ?? DEFAULT_MIN_LUMA_VARIANCE,
    });
  } catch (err) {
    if (params.deleteExport !== undefined) {
      try {
        await params.deleteExport(params.exportId, containerExt);
      } catch {
        // Never mask post-mux validation error.
      }
    }
    throw err;
  }
}

async function finalizeAndCommit(ctx: {
  readonly params: ExportTimelineParams;
  readonly totalVideoFrames: number;
  readonly startMs: number;
  readonly created: Awaited<
    ReturnType<ReturnType<typeof createMediabunnyExportBackend>["createOutputAndEncoders"]>
  >;
  readonly mux: ExportMuxCoordinator;
  readonly teardown: {
    outputFinalized: boolean;
    streamCommitted: boolean;
    closeVideoOnce: () => void;
    closeAudioOnce: () => void;
    exportStream: Awaited<ReturnType<ExportTimelineParams["blobStore"]["openExportStream"]>>;
  };
  readonly audioFrameCount: number;
  readonly mastering: ExportTimelineResult["mastering"];
}) {
  ctx.params.onProgress?.({
    phase: "finalize",
    fraction: 1,
    framesEncoded: ctx.totalVideoFrames,
    totalFrames: ctx.totalVideoFrames,
    elapsedMs: performance.now() - ctx.startMs,
  });
  await ctx.created.videoEncoder.flush();
  if (ctx.created.audioEncoder !== null) await ctx.created.audioEncoder.flush();
  await ctx.mux.awaitPending();
  ctx.mux.assertNoMuxError();
  await ctx.created.output.finalize();
  ctx.teardown.outputFinalized = true;
  await ctx.teardown.exportStream.commit();
  ctx.teardown.streamCommitted = true;
  ctx.teardown.closeVideoOnce();
  ctx.teardown.closeAudioOnce();
  return {
    containerExt: ctx.created.containerExt,
    videoCodec: ctx.created.videoCodec,
    audioCodec: ctx.created.audioCodec,
    byteLength: ctx.mux.getVideoByteLength() + ctx.mux.getAudioByteLength(),
    audioFrameCount: ctx.audioFrameCount,
    mastering: ctx.mastering,
  };
}

async function setupExportSession(
  ctx: {
    readonly params: ExportTimelineParams;
    readonly cfg: ReturnType<typeof validateExportParams>;
    readonly linked: ReturnType<typeof createLinkedAbort>;
  },
  exportStream: Awaited<ReturnType<ExportTimelineParams["blobStore"]["openExportStream"]>>,
) {
  const backend = ctx.params.backend ?? createMediabunnyExportBackend();
  const created = await backend.createOutputAndEncoders({
    pipeline: ctx.cfg.pipeline,
    widthPx: ctx.params.widthPx,
    heightPx: ctx.params.heightPx,
    fps: ctx.params.fps,
    videoBitrateBps: ctx.params.videoBitrateBps ?? DEFAULT_EXPORT_VIDEO_BITRATE_BPS,
    audioBitrateBps: ctx.params.audioBitrateBps ?? DEFAULT_EXPORT_AUDIO_BITRATE_BPS,
    sampleRateHz: ctx.params.audioSource?.sampleRateHz ?? DEFAULT_SAMPLE_RATE_HZ,
    hasAudio: ctx.params.audioSource !== undefined,
    videoCodecOverride: ctx.params.videoCodecOverride,
    audioCodecOverride: ctx.params.audioCodecOverride,
    exportStream,
    onFatalError: (err) => ctx.linked.abortWith(err),
  });
  const mux = createExportMuxCoordinator(created.output, (err) => ctx.linked.abortWith(err));
  created.connectOnVideoChunk(mux.onVideoChunk);
  created.connectOnAudioChunk(mux.onAudioChunk);
  return { created, mux };
}

async function runMuxAndCommit(ctx: {
  readonly params: ExportTimelineParams;
  readonly cfg: ReturnType<typeof validateExportParams>;
  readonly pass1: AudioPass1Result | null;
  readonly containerExt: ExportContainerExt;
  readonly linked: ReturnType<typeof createLinkedAbort>;
  readonly startMs: number;
}) {
  const { params, cfg, pass1, linked, startMs } = ctx;
  const exportStream = await params.blobStore.openExportStream(params.exportId, ctx.containerExt);
  let videoEnc: IVideoExportEncoder | null = null;
  let audioEnc: IAudioExportEncoder | null = null;
  const teardown = {
    mux: null as ExportMuxCoordinator | null,
    output: null as IExportMuxOutput | null,
    outputFinalized: false,
    closeVideoOnce: makeOnceCloser(() => videoEnc),
    closeAudioOnce: makeOnceCloser(() => audioEnc),
    exportStream,
    streamCommitted: false,
  };
  try {
    const { created, mux } = await setupExportSession({ params, cfg, linked }, exportStream);
    videoEnc = created.videoEncoder;
    audioEnc = created.audioEncoder;
    teardown.output = created.output;
    teardown.mux = mux;
    await created.output.start();
    const pass2 =
      pass1 !== null && params.audioSource !== undefined
        ? streamMasteredAudioPass2(params.audioSource, pass1, linked.controller.signal)
        : null;
    const audioSlices =
      pass2 !== null
        ? sliceAudioStream(pass2.chunks, cfg.audioSliceFrames)[Symbol.asyncIterator]()
        : null;
    const audioFrameCount = await runInterleavedEncodeLoop({
      params,
      totalVideoFrames: cfg.totalVideoFrames,
      gopFrames: cfg.gopFrames,
      videoEncoder: created.videoEncoder,
      audioEncoder: created.audioEncoder,
      audioSlices,
      createAudioData: created.createAudioData,
      mux,
      signal: linked.controller.signal,
      startMs,
    });
    return await finalizeAndCommit({
      params,
      totalVideoFrames: cfg.totalVideoFrames,
      startMs,
      created,
      mux,
      teardown,
      audioFrameCount,
      mastering: pass2 !== null ? pass2.getReport() : null,
    });
  } catch (err) {
    linked.abortWith(err);
    await runPreCommitTeardown(teardown);
    throw err;
  }
}

/**
 * End-to-end local hardware export pipeline (`REQ-MED-06`, `REQ-MED-07`, `REQ-PERF-04`).
 * Runs Pass 1 BS.1770-4 loudness analysis before opening OPFS streams, enforces bounded
 * `encodeQueueSize` backpressure (`Video > 6` / `Audio > 8`) with abort-linked error wake-up,
 * interleaves 100 ms `f32-planar` mastered audio with video, and isolates post-commit validation.
 */
export async function exportTimeline(params: ExportTimelineParams): Promise<ExportTimelineResult> {
  const startMs = performance.now();
  const cfg = validateExportParams(params);
  const linked = createLinkedAbort(params.signal);
  const hasAudio = params.audioSource !== undefined;
  const containerExt: ExportContainerExt = cfg.pipeline === "webcodecs-mp4" ? "mp4" : "webm";

  try {
    let pass1: AudioPass1Result | null = null;
    if (params.audioSource !== undefined) {
      params.onProgress?.({
        phase: "audio_pass1",
        fraction: 0,
        framesEncoded: 0,
        totalFrames: cfg.totalVideoFrames,
        elapsedMs: performance.now() - startMs,
      });
      pass1 = await runAudioPass1(params.audioSource, params.mastering, linked.controller.signal);
    }

    const committed = await runMuxAndCommit({ params, cfg, pass1, containerExt, linked, startMs });
    const validation = await runPostCommitValidation(
      params,
      committed.containerExt,
      cfg.totalVideoFrames,
      hasAudio,
      startMs,
    );
    const elapsedMs = performance.now() - startMs;
    params.onProgress?.({
      phase: "done",
      fraction: 1,
      framesEncoded: cfg.totalVideoFrames,
      totalFrames: cfg.totalVideoFrames,
      elapsedMs,
    });
    return {
      exportId: params.exportId,
      ...committed,
      videoFrameCount: cfg.totalVideoFrames,
      durationSec: params.durationSec,
      widthPx: params.widthPx,
      heightPx: params.heightPx,
      fps: params.fps,
      validation,
      elapsedMs,
    };
  } finally {
    linked.detach();
  }
}
