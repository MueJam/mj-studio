import {
  type NonNegativeFlicks,
  nonNegativeFlicks,
  type SilenceSpan,
  type TranscriptWord,
} from "@muejam/sdk";
import { z } from "zod";

/** Target ASR sample rate required by Parakeet TDT 0.6B (`16 kHz` mono). */
export const ASR_SAMPLE_RATE_HZ = 16_000;

/** Minimum accepted input audio sample rate. */
export const MIN_SOURCE_SAMPLE_RATE_HZ = 8_000;

/** Maximum accepted input audio sample rate. */
export const MAX_SOURCE_SAMPLE_RATE_HZ = 192_000;

/** Maximum OPFS cache footprint for ASR model shards (`1.5 GiB`, `T-019`). */
export const MAX_ASR_MODEL_CACHE_BYTES = 1_610_612_736;

/** Hard upper bound from job end to `device.destroy()` + worker termination (`REQ-PERF-07`). */
export const ASR_TEARDOWN_DEADLINE_MS = 2_000;

/** Default idle grace period counted strictly inside `ASR_TEARDOWN_DEADLINE_MS`. */
export const DEFAULT_IDLE_TEARDOWN_MS = 250;

/** Maximum configurable idle grace period so `idleTeardownMs + ackTimeoutMs <= 2_000 ms`. */
export const MAX_IDLE_TEARDOWN_MS = 1_500;

/** Safety margin reserved inside `ASR_TEARDOWN_DEADLINE_MS` for timer/message jitter. */
export const ASR_TEARDOWN_SAFETY_MARGIN_MS = 200;

/** Maximum time the Worker 7 host waits on one teardown step before forcing GPU cleanup. */
export const ASR_TEARDOWN_STEP_TIMEOUT_MS = 100;

/** Maximum acceptable word-level timestamp MAE in milliseconds (`T-019`). */
export const MAX_WORD_TIMESTAMP_MAE_MS = 40;

/** Finite dBFS floor for digital silence so JSON/Zod serialization never emits `-Infinity`. */
export const MIN_SILENCE_PEAK_DB = -120.0;

/** Finite dBFS ceiling matching `SilenceSpanSchema` so host output always validates. */
export const MAX_SILENCE_PEAK_DB = 24.0;

/** Default silence detection threshold in dBFS. */
export const DEFAULT_SILENCE_THRESHOLD_DB = -40.0;

/** Default minimum silence span duration in milliseconds. */
export const DEFAULT_SILENCE_MIN_DURATION_MS = 200;

/** Default transcription window length in seconds. */
export const DEFAULT_WINDOW_SEC = 30;

/** Default overlap length between adjacent transcription windows in seconds. */
export const DEFAULT_OVERLAP_SEC = 2;

/** Maximum total words emitted per ASR job (`Power of 10` bound). */
export const MAX_ASR_WORDS = 200_000;

/** Maximum total silence spans emitted per ASR job (`Power of 10` bound). */
export const MAX_SILENCE_SPANS = 50_000;

/** Maximum transcription windows per ASR job (`Power of 10` loop bound). */
export const MAX_ASR_WINDOWS = 100_000;

/** Maximum characters per transcript word (matches `TranscriptWordSchema`). */
export const MAX_WORD_TEXT_CHARS = 256;

/** Maximum shards allowed in one model manifest (`Power of 10` bound). */
export const MAX_MANIFEST_FILES = 32;

/** Safe single-segment cache path identifier pattern (rejects slashes and `..`). */
export const SAFE_CACHE_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

/** Lowercase 64-character SHA-256 hex digest pattern. */
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/** Discriminated error codes raised by Worker 7 ASR components. */
export type AsrErrorCode =
  | "ASR_DISABLED"
  | "ASR_BUSY"
  | "ASR_ABORTED"
  | "INVALID_AUDIO_INPUT"
  | "DISALLOWED_MODEL_URL"
  | "MODEL_MANIFEST_INVALID"
  | "MODEL_HASH_MISMATCH"
  | "MODEL_SIZE_MISMATCH"
  | "MODEL_CACHE_QUOTA_EXCEEDED"
  | "MODEL_CACHE_IO_ERROR"
  | "MODEL_NOT_LOADED"
  | "GPU_UNAVAILABLE"
  | "GPU_DEVICE_LOST"
  | "TEARDOWN_TIMEOUT"
  | "WORKER_PROTOCOL_ERROR"
  | "WORKER_CRASHED"
  | "LIMIT_EXCEEDED";

/** Structured error thrown by the isolated ASR subsystem. */
export class AsrError extends Error {
  public readonly code: AsrErrorCode;

  public constructor(code: AsrErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AsrError";
    this.code = code;
  }
}

/** Validate a single path segment for model cache layout (rejects `..` and separators). */
export function isSafeCacheSegment(value: string): boolean {
  return SAFE_CACHE_SEGMENT_RE.test(value) && !value.includes("..");
}

/** Zod schema describing one model shard file inside a Parakeet manifest. */
export const AsrModelFileSchema = z.object({
  fileName: z
    .string()
    .refine(isSafeCacheSegment, "fileName must be a safe single segment without '..'"),
  downloadUrl: z.string().url(),
  expectedBytes: z.number().int().positive().max(MAX_ASR_MODEL_CACHE_BYTES),
  sha256: z.string().regex(SHA256_HEX_RE, "sha256 must be lowercase 64-char hex"),
});
export type AsrModelFileSpec = z.infer<typeof AsrModelFileSchema>;

/** Zod schema validating an ASR model manifest with duplicate and quota guards. */
export const AsrModelManifestSchema = z
  .object({
    modelId: z
      .string()
      .refine(isSafeCacheSegment, "modelId must be a safe single segment without '..'"),
    version: z
      .string()
      .refine(isSafeCacheSegment, "version must be a safe single segment without '..'"),
    files: z.array(AsrModelFileSchema).min(1).max(MAX_MANIFEST_FILES),
  })
  .superRefine((manifest, ctx) => {
    const seen = new Set<string>();
    let totalBytes = 0;
    for (const file of manifest.files) {
      if (seen.has(file.fileName)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate model fileName: ${file.fileName}`,
        });
      }
      seen.add(file.fileName);
      totalBytes += file.expectedBytes;
    }
    if (totalBytes > MAX_ASR_MODEL_CACHE_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Manifest total ${totalBytes} exceeds ${MAX_ASR_MODEL_CACHE_BYTES} bytes`,
      });
    }
  });
export type AsrModelManifest = z.infer<typeof AsrModelManifestSchema>;

/** Zod schema for word-level timestamps in exact non-negative `int53` Flicks. */
export const TranscriptWordSchema = z
  .object({
    wordId: z.string().min(1).max(128),
    text: z.string().min(1).max(MAX_WORD_TEXT_CHARS),
    startFlicks: z.number().int().nonnegative().safe(),
    endFlicks: z.number().int().positive().safe(),
    confidenceNorm: z.number().finite().min(0).max(1),
    speakerId: z.string().min(1).max(64).optional(),
  })
  .refine((word) => word.startFlicks < word.endFlicks, "startFlicks must be < endFlicks");

/** Zod schema for finite silence spans (`peakDb >= -120.0`, JSON-safe). */
export const SilenceSpanSchema = z
  .object({
    startFlicks: z.number().int().nonnegative().safe(),
    endFlicks: z.number().int().positive().safe(),
    peakDb: z.number().finite().min(MIN_SILENCE_PEAK_DB).max(MAX_SILENCE_PEAK_DB),
  })
  .refine((span) => span.startFlicks < span.endFlicks, "startFlicks must be < endFlicks");

/** Zod schema for the serialized semantic transcript document written by `T-010`/`T-031`. */
export const AsrTranscriptDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  assetSha256: z.string().regex(SHA256_HEX_RE),
  modelId: z.string().refine(isSafeCacheSegment),
  modelVersion: z.string().refine(isSafeCacheSegment),
  sampleRateHz: z.literal(ASR_SAMPLE_RATE_HZ),
  durationFlicks: z.number().int().nonnegative().safe(),
  words: z.array(TranscriptWordSchema).max(MAX_ASR_WORDS).readonly(),
  silences: z.array(SilenceSpanSchema).max(MAX_SILENCE_SPANS).readonly(),
});

/** Brand validated wire transcript fields with `@muejam/sdk` `NonNegativeFlicks`. */
export function brandTranscriptDocument(
  raw: z.infer<typeof AsrTranscriptDocumentSchema>,
): AsrTranscriptDocument {
  return {
    schemaVersion: 1,
    assetSha256: raw.assetSha256,
    modelId: raw.modelId,
    modelVersion: raw.modelVersion,
    sampleRateHz: ASR_SAMPLE_RATE_HZ,
    durationFlicks: nonNegativeFlicks(raw.durationFlicks),
    words: raw.words.map((word) => {
      const base: TranscriptWord = {
        wordId: word.wordId,
        text: word.text,
        startFlicks: nonNegativeFlicks(word.startFlicks),
        endFlicks: nonNegativeFlicks(word.endFlicks),
        confidenceNorm: word.confidenceNorm,
      };
      return word.speakerId !== undefined ? { ...base, speakerId: word.speakerId } : base;
    }),
    silences: raw.silences.map((span) => ({
      startFlicks: nonNegativeFlicks(span.startFlicks),
      endFlicks: nonNegativeFlicks(span.endFlicks),
      peakDb: span.peakDb,
    })),
  };
}

/** Typed transcript document matching `@muejam/sdk` `TranscriptWord` and `SilenceSpan`. */
export interface AsrTranscriptDocument {
  readonly schemaVersion: 1;
  readonly assetSha256: string;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly sampleRateHz: typeof ASR_SAMPLE_RATE_HZ;
  readonly durationFlicks: NonNegativeFlicks;
  readonly words: readonly TranscriptWord[];
  readonly silences: readonly SilenceSpan[];
}

/** Raw word timestamp emitted by `IParakeetBackend` relative to window start (seconds). */
export interface RawAsrWord {
  readonly text: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly confidenceNorm: number;
  readonly speakerId?: string;
}

/** Window transcription output returned by `IParakeetBackend`. */
export interface AsrWindowResult {
  readonly words: readonly RawAsrWord[];
}

/** Metrics emitted after GPU device and buffer teardown. */
export interface AsrTeardownMetrics {
  readonly destroyed: boolean;
  readonly destroyedBufferCount: number;
  readonly retainedBufferCount: number;
  readonly elapsedMs: number;
}

/** Live Worker 7 status snapshot. */
export interface AsrWorkerStatus {
  readonly modelLoaded: boolean;
  readonly modelId: string | null;
  readonly modelVersion: string | null;
  readonly busy: boolean;
  readonly cachedBytes: number;
  readonly gpuDeviceActive: boolean;
  readonly retainedBufferCount: number;
}

/** Metadata entry describing one cached model revision in `/opfs/asr-models/`. */
export interface CachedModelEntry {
  readonly modelId: string;
  readonly version: string;
  readonly fileName: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly lastAccessMs: number;
}

/** Structural port for a tracked WebGPU buffer handle. */
export interface IAsrGpuBufferPort {
  destroy(): void;
}

/** Structural port for WebGPU device lost event info. */
export interface IAsrGpuDeviceLostInfo {
  readonly reason?: string;
  readonly message: string;
}

/** Structural port for an isolated Worker 7 `GPUDevice`. */
export interface IAsrGpuDevicePort {
  readonly lost: Promise<IAsrGpuDeviceLostInfo>;
  destroy(): void;
}

/** Structural port for requesting an isolated `GPUDevice`. */
export interface IAsrGpuAdapterPort {
  requestDevice(): Promise<IAsrGpuDevicePort>;
}

/** Dependency-inverted Parakeet TDT 0.6B inference backend port (`T-031`/`T-032`). */
export interface IParakeetBackend {
  load(params: {
    readonly manifest: AsrModelManifest;
    readonly device: IAsrGpuDevicePort;
    readonly trackBuffer: (buffer: IAsrGpuBufferPort) => IAsrGpuBufferPort;
    readonly signal: AbortSignal;
  }): Promise<void>;
  transcribeWindow(params: {
    readonly pcm16kHz: Float32Array;
    readonly windowStartSec: number;
    readonly language?: string;
    readonly signal: AbortSignal;
  }): Promise<AsrWindowResult>;
  dispose(): void | Promise<void>;
}

/** Writable streaming handle returned by `IAsrModelCacheStore.openTempWrite`. */
export interface IAsrCacheWriteHandle {
  write(chunk: Uint8Array): Promise<void>;
  commit(finalPath: string): Promise<void>;
  abort(): Promise<void>;
}

/** Structural port for dedicated ASR model cache storage (never shares Worker 6 locks). */
export interface IAsrModelCacheStore {
  listEntries(): Promise<readonly CachedModelEntry[]>;
  getFileSize(relativePath: string): Promise<number | null>;
  openTempWrite(tempPath: string): Promise<IAsrCacheWriteHandle>;
  deleteFile(relativePath: string): Promise<void>;
  recordMetadata(entry: CachedModelEntry): Promise<void>;
  deleteMetadata(relativePath: string): Promise<void>;
}

/** Structural port delivering PCM windows to Worker 7 without holding OPFS locks. */
export interface IAsrAudioChunkProvider {
  readSamples(params: {
    readonly assetSha256: string;
    readonly startSample: number;
    readonly frameCount: number;
    readonly signal: AbortSignal;
  }): Promise<Float32Array>;
}

/** Minimal `Worker` port with crash and deserialization error hooks. */
export interface IAsrWorkerPort {
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: { readonly message?: string; readonly error?: unknown }) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}
