export { type AsrWorkerGlobalScopePort, attachAsrWorkerScope } from "./asr.worker";
export {
  AsrWorkerClient,
  type AsrWorkerClientOptions,
  type TranscribeJobParams,
} from "./asr-worker-client";
export { AsrWorkerHost, type AsrWorkerHostOptions } from "./asr-worker-host";
export { AsrGpuLifecycle, type AsrGpuLifecycleOptions } from "./gpu-lifecycle";
export {
  AsrModelCacheManager,
  type AsrModelCacheOptions,
  validateModelDownloadUrl,
} from "./model-cache";
export {
  type AsrOkPayload,
  type AsrWorkerRequest,
  AsrWorkerRequestSchema,
  type AsrWorkerResponse,
  AsrWorkerResponseSchema,
} from "./protocol";
export { encodeBitLengthTrailer, StreamingSha256 } from "./sha256";
export {
  type SilenceDetectorConfig,
  StreamingSilenceDetector,
} from "./silence-detector";
export {
  type AlignRawWordsParams,
  alignRawWordsToFlicks,
  computeWordTimestampMaeMs,
  resampleTo16kHzMono,
} from "./timestamp-align";
export {
  ASR_SAMPLE_RATE_HZ,
  ASR_TEARDOWN_DEADLINE_MS,
  ASR_TEARDOWN_SAFETY_MARGIN_MS,
  ASR_TEARDOWN_STEP_TIMEOUT_MS,
  AsrError,
  type AsrErrorCode,
  AsrModelFileSchema,
  type AsrModelFileSpec,
  type AsrModelManifest,
  AsrModelManifestSchema,
  type AsrTeardownMetrics,
  type AsrTranscriptDocument,
  AsrTranscriptDocumentSchema,
  type AsrWindowResult,
  type AsrWorkerStatus,
  brandTranscriptDocument,
  type CachedModelEntry,
  DEFAULT_IDLE_TEARDOWN_MS,
  DEFAULT_OVERLAP_SEC,
  DEFAULT_SILENCE_MIN_DURATION_MS,
  DEFAULT_SILENCE_THRESHOLD_DB,
  DEFAULT_WINDOW_SEC,
  type IAsrAudioChunkProvider,
  type IAsrCacheWriteHandle,
  type IAsrGpuAdapterPort,
  type IAsrGpuBufferPort,
  type IAsrGpuDeviceLostInfo,
  type IAsrGpuDevicePort,
  type IAsrModelCacheStore,
  type IAsrWorkerPort,
  type IParakeetBackend,
  isSafeCacheSegment,
  MAX_ASR_MODEL_CACHE_BYTES,
  MAX_ASR_WINDOWS,
  MAX_ASR_WORDS,
  MAX_IDLE_TEARDOWN_MS,
  MAX_MANIFEST_FILES,
  MAX_SILENCE_PEAK_DB,
  MAX_SILENCE_SPANS,
  MAX_SOURCE_SAMPLE_RATE_HZ,
  MAX_WORD_TEXT_CHARS,
  MAX_WORD_TIMESTAMP_MAE_MS,
  MIN_SILENCE_PEAK_DB,
  MIN_SOURCE_SAMPLE_RATE_HZ,
  type RawAsrWord,
  SAFE_CACHE_SEGMENT_RE,
  SHA256_HEX_RE,
  SilenceSpanSchema,
  TranscriptWordSchema,
} from "./types";
