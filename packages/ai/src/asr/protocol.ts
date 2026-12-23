import { z } from "zod";
import {
  AsrModelManifestSchema,
  AsrTranscriptDocumentSchema,
  DEFAULT_OVERLAP_SEC,
  DEFAULT_SILENCE_MIN_DURATION_MS,
  DEFAULT_SILENCE_THRESHOLD_DB,
  DEFAULT_WINDOW_SEC,
  MAX_SOURCE_SAMPLE_RATE_HZ,
  MIN_SOURCE_SAMPLE_RATE_HZ,
  SHA256_HEX_RE,
} from "./types";

const RequestIdSchema = z.string().min(1).max(128);
const JobIdSchema = z.string().min(1).max(128);

/** Request union accepted by Worker 7 (`AsrWorkerHost`). */
export const AsrWorkerRequestSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("load_model"),
    requestId: RequestIdSchema,
    manifest: AsrModelManifestSchema,
  }),
  z.object({
    type: z.literal("transcribe"),
    requestId: RequestIdSchema,
    jobId: JobIdSchema,
    assetSha256: z.string().regex(SHA256_HEX_RE),
    sourceRateHz: z.number().finite().min(MIN_SOURCE_SAMPLE_RATE_HZ).max(MAX_SOURCE_SAMPLE_RATE_HZ),
    totalSamples: z.number().int().nonnegative().safe(),
    windowSec: z.number().finite().positive().max(120).default(DEFAULT_WINDOW_SEC),
    overlapSec: z.number().finite().nonnegative().max(30).default(DEFAULT_OVERLAP_SEC),
    silenceThresholdDb: z.number().finite().min(-120).max(0).default(DEFAULT_SILENCE_THRESHOLD_DB),
    silenceMinDurationMs: z
      .number()
      .int()
      .positive()
      .max(60_000)
      .default(DEFAULT_SILENCE_MIN_DURATION_MS),
    language: z.string().min(2).max(16).optional(),
  }),
  z.object({
    type: z.literal("cancel"),
    requestId: RequestIdSchema,
    jobId: JobIdSchema,
  }),
  z.object({
    type: z.literal("teardown"),
    requestId: RequestIdSchema,
  }),
  z.object({
    type: z.literal("status"),
    requestId: RequestIdSchema,
  }),
]);
export type AsrWorkerRequest = z.infer<typeof AsrWorkerRequestSchema>;

const AsrErrorPayloadSchema = z.object({
  code: z.enum([
    "ASR_DISABLED",
    "ASR_BUSY",
    "ASR_ABORTED",
    "INVALID_AUDIO_INPUT",
    "DISALLOWED_MODEL_URL",
    "MODEL_MANIFEST_INVALID",
    "MODEL_HASH_MISMATCH",
    "MODEL_SIZE_MISMATCH",
    "MODEL_CACHE_QUOTA_EXCEEDED",
    "MODEL_CACHE_IO_ERROR",
    "MODEL_NOT_LOADED",
    "GPU_UNAVAILABLE",
    "GPU_DEVICE_LOST",
    "TEARDOWN_TIMEOUT",
    "WORKER_PROTOCOL_ERROR",
    "WORKER_CRASHED",
    "LIMIT_EXCEEDED",
  ]),
  message: z.string().min(1).max(1024),
});

const AsrTeardownMetricsSchema = z.object({
  destroyed: z.boolean(),
  destroyedBufferCount: z.number().int().nonnegative().safe(),
  retainedBufferCount: z.number().int().nonnegative().safe(),
  elapsedMs: z.number().finite().nonnegative(),
});

const AsrWorkerStatusSchema = z.object({
  modelLoaded: z.boolean(),
  modelId: z.string().nullable(),
  modelVersion: z.string().nullable(),
  busy: z.boolean(),
  cachedBytes: z.number().int().nonnegative().safe(),
  gpuDeviceActive: z.boolean(),
  retainedBufferCount: z.number().int().nonnegative().safe(),
});

const AsrOkPayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("load_model"),
    modelId: z.string().min(1),
    modelVersion: z.string().min(1),
    cachedBytes: z.number().int().nonnegative().safe(),
  }),
  z.object({
    kind: z.literal("transcribe"),
    document: AsrTranscriptDocumentSchema,
  }),
  z.object({
    kind: z.literal("cancel"),
    cancelled: z.boolean(),
  }),
  z.object({
    kind: z.literal("teardown"),
    metrics: AsrTeardownMetricsSchema,
  }),
  z.object({
    kind: z.literal("status"),
    status: AsrWorkerStatusSchema,
  }),
]);

/** Response union emitted by Worker 7 (`AsrWorkerHost`). */
export const AsrWorkerResponseSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ok"),
    requestId: RequestIdSchema,
    payload: AsrOkPayloadSchema,
  }),
  z.object({
    type: z.literal("progress"),
    requestId: RequestIdSchema,
    jobId: JobIdSchema,
    completedSamples: z.number().int().nonnegative().safe(),
    totalSamples: z.number().int().nonnegative().safe(),
  }),
  z.object({
    type: z.literal("error"),
    requestId: RequestIdSchema,
    error: AsrErrorPayloadSchema,
  }),
]);
export type AsrWorkerResponse = z.infer<typeof AsrWorkerResponseSchema>;
export type AsrOkPayload = z.infer<typeof AsrOkPayloadSchema>;
