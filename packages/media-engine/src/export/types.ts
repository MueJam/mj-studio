import { DEFAULT_SAMPLE_RATE_HZ, type StereoPcmChunk } from "../audio/dsp/types";
import type { ExportPipelineMode } from "../capabilities/types";

export { DEFAULT_SAMPLE_RATE_HZ, type StereoPcmChunk };

/** Strict WebCodecs encoder backpressure queue caps (`REQ-MED-07`, `ADR-0004`). */
export const VIDEO_ENCODE_QUEUE_LIMIT = 6;
export const AUDIO_ENCODE_QUEUE_LIMIT = 8;
export const MAX_DEQUEUE_WAITS_PER_SUBMISSION = 10_000;

/** Canonical ITU-R BS.1770-4 Eq. (5) loudness & ceiling constants (`SRS §3.3.B`). */
export const DEFAULT_TARGET_LUFS = -14.0;
export const DEFAULT_LUFS_TOLERANCE_LU = 0.5;
export const DEFAULT_TRUE_PEAK_CEILING_DBTP = -1.0;
export const DEFAULT_MAX_LIMITER_GR_DB = 3.0;
export const BS1770_ABSOLUTE_GATE_LKFS = -70.0;
export const BS1770_RELATIVE_GATE_LU = -10.0;
export const BS1770_BLOCK_MS = 400;
export const BS1770_HOP_MS = 100;
export const MIN_EXPORT_SAMPLE_RATE_HZ = 8_000;

/** Pass 2 audio interleaving slice length (`100 ms` @ `48 kHz`). */
export const DEFAULT_AUDIO_SLICE_FRAMES = 4_800;

/** Default post-mux normalized `[0.0, 1.0]` Welford luma variance floor (matches `T-008`). */
export const DEFAULT_MIN_LUMA_VARIANCE = 1e-4;
export const DEFAULT_POST_MUX_DURATION_TOLERANCE_FRAMES = 2;
export const DEFAULT_EXPORT_GOP_FRAMES = 30;
export const DEFAULT_EXPORT_VIDEO_BITRATE_BPS = 8_000_000;
export const DEFAULT_EXPORT_AUDIO_BITRATE_BPS = 192_000;
export const DEFAULT_EXPORT_STREAM_CHUNK_BYTES = 2 * 1024 * 1024;
export const MAX_EXPORT_FRAMES = 10_000_000;

/** Supported export container file extensions (`T-010` parity). */
export type ExportContainerExt = "mp4" | "webm";

/** Typed error codes surfaced by the export pipeline. */
export type ExportErrorCode =
  | "EXPORT_PIPELINE_UNAVAILABLE"
  | "INVALID_EXPORT_CONFIG"
  | "EXPORT_ABORTED"
  | "ENCODER_ERROR"
  | "MUX_ERROR"
  | "AUDIO_PASS_MISMATCH"
  | "POST_MUX_VALIDATION_FAILED"
  | "BLANK_EXPORT_LUMA"
  | "BACKPRESSURE_TIMEOUT";

/** Structured error thrown loudly on export configuration, mastering, encoding, or validation failure. */
export class ExportError extends Error {
  public readonly code: ExportErrorCode;

  public constructor(
    code: ExportErrorCode,
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, options);
    this.name = "ExportError";
    this.code = code;
  }
}

/**
 * Random-access chunk matching both `mediabunny` `StreamTargetChunk` and
 * `@muejam/storage`'s `BlobWriteChunk` (`position`, zero cross-package import).
 */
export interface ExportStreamChunk {
  readonly type: "write";
  readonly data: Uint8Array;
  readonly position: number;
}

/** Streaming OPFS write session structurally assignable from `@muejam/storage` `IBlobWriteStream`. */
export interface IExportWriteStream {
  readonly writable: WritableStream<ExportStreamChunk>;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

/** Structural subset of `@muejam/storage`'s `IBlobStore` keeping packages strictly acyclic. */
export interface IExportBlobStore {
  openExportStream(exportId: string, ext: ExportContainerExt): Promise<IExportWriteStream>;
}

/** Structural `VideoFrame` closed unconditionally in `try/finally`. */
export interface IExportVideoFrame {
  readonly timestamp: number;
  readonly duration?: number | null;
  readonly displayWidth: number;
  readonly displayHeight: number;
  close(): void;
}

/** Structural `AudioData` closed unconditionally in `try/finally`. */
export interface IExportAudioData {
  readonly timestamp: number;
  readonly numberOfFrames: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  close(): void;
}

/** Structural encoded WebCodecs chunk forwarded to the serialized mux coordinator. */
export interface IEncodedExportPacket {
  readonly byteLength: number;
  readonly timestamp: number;
  readonly duration: number | null;
  readonly type: "key" | "delta";
  copyTo(destination: Uint8Array): void;
}

/** Minimal dequeue-event source shared by both video and audio backpressure gates. */
export interface IQueueDequeueSource {
  readonly encodeQueueSize: number;
  addEventListener(type: "dequeue", listener: () => void): void;
  removeEventListener(type: "dequeue", listener: () => void): void;
}

/** Structural `VideoEncoder` interface enforcing `encodeQueueSize > 6` backpressure. */
export interface IVideoExportEncoder extends IQueueDequeueSource {
  encode(frame: IExportVideoFrame, options?: { readonly keyFrame?: boolean }): void;
  flush(): Promise<void>;
  close(): void;
}

/** Structural `AudioEncoder` interface enforcing `encodeQueueSize > 8` backpressure. */
export interface IAudioExportEncoder extends IQueueDequeueSource {
  encode(data: IExportAudioData): void;
  flush(): Promise<void>;
  close(): void;
}

/** Structural Mediabunny `Output` muxer wrapper. */
export interface IExportMuxOutput {
  start(): Promise<void>;
  addEncodedVideoPacket(
    chunk: IEncodedExportPacket,
    metadata?: Record<string, unknown>,
  ): Promise<void>;
  addEncodedAudioPacket(
    chunk: IEncodedExportPacket,
    metadata?: Record<string, unknown>,
  ): Promise<void>;
  finalize(): Promise<void>;
  cancel(): Promise<void>;
}

/** Resettable 2-pass stereo PCM source (`Pass 1` measurement, `Pass 2` mastering + encode). */
export interface IExportAudioSource {
  readonly sampleRateHz: number;
  openPass(signal?: AbortSignal): AsyncIterable<StereoPcmChunk>;
}

/** Produces one composited `VideoFrame` at exact index-multiplied microsecond timestamp. */
export interface IExportFrameRenderer {
  renderFrameAtIndex(
    frameIdx: number,
    timestampUs: number,
    durationUs: number,
    signal?: AbortSignal,
  ): Promise<IExportVideoFrame>;
}

/** Factory creating muxer output, video encoder, and optional audio encoder for one export job. */
export interface IExportBackend {
  createOutputAndEncoders(params: {
    readonly pipeline: Exclude<ExportPipelineMode, "cloud-render-p1">;
    readonly widthPx: number;
    readonly heightPx: number;
    readonly fps: number;
    readonly videoBitrateBps: number;
    readonly audioBitrateBps: number;
    readonly sampleRateHz: number;
    readonly hasAudio: boolean;
    readonly videoCodecOverride?: string | undefined;
    readonly audioCodecOverride?: string | undefined;
    readonly exportStream: IExportWriteStream;
    readonly onFatalError: (err: unknown) => void;
  }): Promise<{
    readonly containerExt: ExportContainerExt;
    readonly videoCodec: string;
    readonly audioCodec: string | null;
    readonly videoEncoder: IVideoExportEncoder;
    readonly audioEncoder: IAudioExportEncoder | null;
    readonly output: IExportMuxOutput;
    connectOnVideoChunk(
      handler: (chunk: IEncodedExportPacket, metadata?: Record<string, unknown>) => Promise<void>,
    ): void;
    connectOnAudioChunk(
      handler: (chunk: IEncodedExportPacket, metadata?: Record<string, unknown>) => Promise<void>,
    ): void;
    createAudioData(
      left: Float32Array,
      right: Float32Array,
      timestampUs: number,
      sampleRateHz: number,
    ): IExportAudioData;
  }>;
}

/** BS.1770-4 Pass 1 loudness measurement result. */
export interface Bs1770Measurement {
  readonly integratedLufs: number | null;
  readonly absoluteBlockCount: number;
  readonly gatedBlockCount: number;
  readonly totalBlocks: number;
  readonly normalizationSkipped: boolean;
}

/** Optional Eq. (5) mastering configuration overrides. */
export interface MasteringConfig {
  readonly targetLufs?: number | undefined;
  readonly ceilingDbtp?: number | undefined;
  readonly maxLimiterGrDb?: number | undefined;
  readonly lookaheadMs?: number | undefined;
  readonly releaseMs?: number | undefined;
}

/** Computed Pass 1 -> Pass 2 makeup gain plan with transient-protection cap. */
export interface MasteringPlan {
  readonly makeupGainDb: number;
  readonly makeupGainLinear: number;
  readonly desiredGainDb: number;
  readonly peakCapped: boolean;
  readonly normalizationSkipped: boolean;
  readonly targetLufs: number;
  readonly ceilingDbtp: number;
  readonly maxLimiterGrDb: number;
}

/** Complete 2-pass Eq. (5) mastering telemetry returned with every export. */
export interface MasteringReport {
  readonly inputLufs: number | null;
  readonly rawTruePeakDbtp: number;
  readonly outputLufs: number | null;
  readonly outputTruePeakDbtp: number;
  readonly makeupGainDb: number;
  readonly peakCapped: boolean;
  readonly normalizationSkipped: boolean;
  readonly maxLimiterReductionDb: number;
  readonly totalFrames: number;
}

/** Container metadata probed post-mux for structural and luma validation. */
export interface ProbedExportContainer {
  readonly byteLength: number;
  readonly hasVideoTrack: boolean;
  readonly hasAudioTrack: boolean;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly durationSec: number;
  readonly lumaVariances: readonly number[];
}

export interface PostMuxExpectation {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fps: number;
  readonly durationSec: number;
  readonly hasAudio: boolean;
}

export interface PostMuxValidationResult {
  readonly valid: boolean;
  readonly byteLength: number;
  readonly durationSec: number;
  readonly lumaVariances: readonly number[];
}

/** Validates finalized container structure and sampled frame luma variance. */
export interface IPostMuxValidator {
  validate(params: {
    readonly blob: Blob;
    readonly expected: PostMuxExpectation;
    readonly requireNonBlankLuma: boolean;
    readonly minLumaVariance: number;
  }): Promise<PostMuxValidationResult>;
}

/** Progress event emitted during export phases without triggering per-frame React root renders. */
export interface ExportProgress {
  readonly phase: "audio_pass1" | "render_and_encode" | "finalize" | "validate" | "done";
  readonly fraction: number;
  readonly framesEncoded: number;
  readonly totalFrames: number;
  readonly elapsedMs: number;
}

/** Full input parameters for `exportTimeline()`. */
export interface ExportTimelineParams {
  readonly exportId: string;
  readonly exportPipeline: ExportPipelineMode;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fps: number;
  readonly durationSec: number;
  readonly gopFrames?: number | undefined;
  readonly videoBitrateBps?: number | undefined;
  readonly audioBitrateBps?: number | undefined;
  readonly videoCodecOverride?: string | undefined;
  readonly audioCodecOverride?: string | undefined;
  readonly audioSliceFrames?: number | undefined;
  readonly mastering?: MasteringConfig | undefined;
  readonly requireNonBlankLuma?: boolean | undefined;
  readonly minLumaVariance?: number | undefined;
  readonly blobStore: IExportBlobStore;
  readonly frameRenderer: IExportFrameRenderer;
  readonly audioSource?: IExportAudioSource | undefined;
  readonly backend?: IExportBackend | undefined;
  readonly postMuxValidator?: IPostMuxValidator | undefined;
  readonly readExportBlob?:
    | ((exportId: string, ext: ExportContainerExt) => Promise<Blob>)
    | undefined;
  readonly deleteExport?:
    | ((exportId: string, ext: ExportContainerExt) => Promise<void>)
    | undefined;
  readonly onProgress?: ((progress: ExportProgress) => void) | undefined;
  readonly signal?: AbortSignal | undefined;
}

/** Final verified export result. */
export interface ExportTimelineResult {
  readonly exportId: string;
  readonly containerExt: ExportContainerExt;
  readonly videoCodec: string;
  readonly audioCodec: string | null;
  readonly byteLength: number;
  readonly videoFrameCount: number;
  readonly audioFrameCount: number;
  readonly durationSec: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fps: number;
  readonly mastering: MasteringReport | null;
  readonly validation: PostMuxValidationResult | null;
  readonly elapsedMs: number;
}
