/** Canonical working sample rate in Hz for the Media-Worker audio mixing bus. */
export const DEFAULT_SAMPLE_RATE_HZ = 48_000;

/** Minimum rolling chunk duration in seconds (`SRS §3.3.B`: 2–4 s windows). */
export const MIN_CHUNK_DURATION_SEC = 2;

/** Default rolling chunk duration in seconds (`144,000` frames at `48 kHz`). */
export const DEFAULT_CHUNK_DURATION_SEC = 3;

/** Maximum rolling chunk duration in seconds (`192,000` frames at `48 kHz`). */
export const MAX_CHUNK_DURATION_SEC = 4;

/** Default lookahead window in milliseconds for Eq. (4) sidechain ducking. */
export const DEFAULT_LOOKAHEAD_MS = 80;

/** Default attack time constant in milliseconds for Eq. (4) linear envelope detection. */
export const DEFAULT_ATTACK_MS = 15;

/** Default release time constant in milliseconds for Eq. (4) linear envelope detection. */
export const DEFAULT_RELEASE_MS = 250;

/** Floor epsilon preventing `log10(0)` in Eq. (4) envelope dB conversion. */
export const ENVELOPE_EPSILON = 1e-6;

/**
 * Symmetric backward & forward query padding in seconds covering overlapping
 * AAC/Opus packets at chunk start and right-hand interpolation samples at chunk end.
 */
export const AUDIO_DECODE_MARGIN_SEC = 0.05;

/** ITU-R BS.775 `-3 dB` surround fold-down coefficient (`1 / sqrt(2)`). */
export const SURROUND_DOWNMIX_GAIN = Math.SQRT1_2;

/** Functional role determining how a timeline audio stem routes through the ducking bus. */
export type AudioStemRole = "voice" | "music" | "other";

/** Eq. (4) branching 1-pole linear envelope + Giannoulis quadratic soft-knee parameters. */
export interface DuckingParams {
  readonly thresholdDb: number;
  readonly ratio: number;
  readonly kneeWidthDb: number;
  readonly attackMs?: number;
  readonly releaseMs?: number;
  readonly lookaheadMs?: number;
}

/**
 * Fail-loud error thrown on decode, `copyTo()`, or malformed sample metadata failures.
 * Never mask an `AudioDecodeError` with zero-filled silent dummy buffers (`REQ-MED-06`).
 */
export class AudioDecodeError extends Error {
  public readonly stemId: string;
  public readonly startFrame: number;

  public constructor(stemId: string, startFrame: number, message: string, cause?: unknown) {
    super(`Audio decode failed for stem "${stemId}" at frame ${startFrame}: ${message}`, { cause });
    this.name = "AudioDecodeError";
    this.stemId = stemId;
    this.startFrame = startFrame;
  }
}

/**
 * Pre-ducked stereo PCM chunk backed by reusable staging `Float32Array` views.
 * Callers must consume or copy into the `AudioWorklet` SAB ring before the next mix call.
 */
export interface StereoPcmChunk {
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly frameCount: number;
  readonly startFrame: number;
  readonly sampleRateHz: number;
}

/** Timeline clip placement and source offset metadata for rolling audio mixing. */
export interface AudioStemClipSpec {
  readonly stemId: string;
  readonly role: AudioStemRole;
  readonly source: Blob;
  readonly timelineStartFrame: number;
  readonly sourceStartFrame: number;
  readonly frameCount: number;
  readonly gainLinear?: number;
}

/**
 * Structural subset of Mediabunny `AudioSample` with units LOCKED STRICTLY to seconds.
 *
 * WARNING: Raw WebCodecs `AudioData` uses microseconds (`1e6x` scale) for `timestamp` and
 * `duration` and must be converted to seconds before conforming to `AudioSampleHandle`.
 */
export interface AudioSampleHandle {
  readonly format: string;
  readonly sampleRate: number;
  readonly numberOfFrames: number;
  readonly numberOfChannels: number;
  readonly timestampSec: number;
  readonly durationSec: number;
  copyTo(
    destination: Float32Array,
    options: { readonly planeIndex: number; readonly format: "f32-planar" },
  ): void;
  close(): void;
}

/** Cumulative handle-safety counters proving zero leaked `AudioSample` / `AudioData` handles. */
export interface AudioHandleAuditSummary {
  readonly openedHandles: number;
  readonly closedHandles: number;
  readonly leakedHandles: number;
  readonly maxConcurrentOpenHandles: number;
  readonly doubleCloseViolations: number;
}

/** Idempotent `WeakSet`-backed lifecycle auditor for decoded audio handles. */
export interface IAudioHandleAuditor {
  onAudioOpen(handle: AudioSampleHandle): void;
  onAudioClose(handle: AudioSampleHandle): void;
  getSummary(): AudioHandleAuditSummary;
}

/** Narrow sink port yielding decoded `AudioSampleHandle` instances in seconds over `[startSec, endSec)`. */
export interface IAudioSampleSinkPort {
  samples(startSec: number, endSec: number): AsyncIterable<AudioSampleHandle>;
}

/** Open track sink session holding the underlying Mediabunny `Input` lifetime. */
export interface IOpenAudioTrackSink {
  readonly sink: IAudioSampleSinkPort | null;
  dispose(): void;
}

/** Dependency-inversion factory opening an audio track sink for a media `Blob`. */
export interface IAudioDecoderBackend {
  openTrackSink(source: Blob, signal?: AbortSignal): Promise<IOpenAudioTrackSink>;
}

/** Windowed stereo decode request targeting caller-owned reusable staging buffers. */
export interface DecodeAudioWindowParams {
  readonly stemId: string;
  readonly source: Blob;
  readonly sourceStartFrame: number;
  readonly frameCount: number;
  readonly targetSampleRateHz: number;
  readonly targetLeft: Float32Array;
  readonly targetRight: Float32Array;
  readonly targetOffset?: number;
  readonly maxSamplesPerWindow?: number;
  readonly signal?: AbortSignal;
}

/** Cached-sink streaming audio decoder writing into caller-owned stereo staging buffers. */
export interface IChunkAudioDecoderPort {
  decodeStereoWindow(params: DecodeAudioWindowParams): Promise<number>;
  evictUnusedStems(activeStemIds: ReadonlySet<string>): void;
  dispose(): void;
}

/** Parameters for in-place Eq. (4) lookahead soft-knee music ducking. */
export interface ApplyDuckingParams {
  readonly musicLeft: Float32Array;
  readonly musicRight: Float32Array;
  readonly sidechainLeft: Float32Array;
  readonly sidechainRight: Float32Array;
  readonly frameCount: number;
}

/** Eq. (4) sidechain ducking processor port with warm-envelope advancement when `!hasMusic`. */
export interface IDuckingProcessorPort {
  readonly lookaheadFrames: number;
  readonly envelopeLin: number;
  reset(): void;
  advanceEnvelopeOnly(
    sidechainLeft: Float32Array,
    sidechainRight: Float32Array,
    frameCount: number,
  ): void;
  applyDuckingInPlace(params: ApplyDuckingParams): void;
}
