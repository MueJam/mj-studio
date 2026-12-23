/** Monthly Free-tier AI Co-Director run allowance (`GTM_AND_ECONOMICS.md §4.1`). */
export const FREE_TIER_MONTHLY_AI_RUNS = 5;

/** Default retry attempts after the initial request (`1 + 2 = 3` total). */
export const DEFAULT_MAX_RETRY_ATTEMPTS = 2;

/** Hard Power-of-10 ceiling on retry attempts (`1 + 4 = 5` max total attempts). */
export const MAX_RETRY_ATTEMPTS_CAP = 4;

/** Default per-request timeout in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** Hard upper ceiling for per-request timeouts in milliseconds. */
export const MAX_TIMEOUT_MS = 120_000;

/** Default initial exponential backoff delay in milliseconds. */
export const DEFAULT_RETRY_BASE_DELAY_MS = 250;

/** Default max backoff delay cap in milliseconds. */
export const DEFAULT_RETRY_MAX_DELAY_MS = 8_000;

/** Max JSON response body size accepted from AI providers (`REQ-SEC-08`, 256 KiB). */
export const MAX_PROVIDER_JSON_BYTES = 256 * 1024;

/** Default max binary audio response size accepted from TTS providers (16 MiB). */
export const DEFAULT_MAX_TTS_AUDIO_BYTES = 16 * 1024 * 1024;

/** Allowed TTS audio MIME types after stripping parameters. */
export const ALLOWED_TTS_MIMES = ["audio/mpeg", "audio/wav", "audio/ogg", "audio/pcm"] as const;
export type TtsAudioMime = (typeof ALLOWED_TTS_MIMES)[number];

/** Bounds protecting request schemas against unbounded payloads. */
export const MAX_LLM_MESSAGES = 128;
export const MAX_LLM_MESSAGE_CHARS = 100_000;
export const MAX_LLM_OUTPUT_TOKENS = 65_536;
export const MAX_TTS_TEXT_CHARS = 5_000;
export const MAX_GEN_MEDIA_PROMPT_CHARS = 2_000;

export const PlanTier = {
  Free: "free",
  Creator: "creator",
  Pro: "pro",
  Studio: "studio",
} as const;
export type PlanTier = (typeof PlanTier)[keyof typeof PlanTier];

export const ProviderCapability = {
  Llm: "llm",
  Tts: "tts",
  GenMedia: "gen_media",
} as const;
export type ProviderCapability = (typeof ProviderCapability)[keyof typeof ProviderCapability];

export const ModelQualityTier = {
  Fast: "fast",
  Standard: "standard",
  Frontier: "frontier",
} as const;
export type ModelQualityTier = (typeof ModelQualityTier)[keyof typeof ModelQualityTier];

export type LlmRole = "system" | "user" | "assistant";
export type LlmStopReason = "stop" | "max_tokens" | "content_filter" | "tool_use" | "other";
export type GenMediaKind = "video" | "image" | "audio";
export type GenMediaJobState = "queued" | "running" | "succeeded" | "failed" | "cancelled";

/** Injectable Web-standard `fetch` port allowing `T-026` allowlist egress wrapping. */
export type ProviderFetchFn = (input: string, init: RequestInit) => Promise<Response>;

export interface RetryPolicy {
  readonly maxRetries: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
}

export interface ProviderCallOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly idempotencyKey?: string;
}

export interface LlmMessage {
  readonly role: LlmRole;
  readonly content: string;
}

export interface LlmRequest {
  readonly modelId: string;
  readonly messages: readonly LlmMessage[];
  readonly maxOutputTokens: number;
  readonly temperature?: number;
  readonly systemPromptCacheKey?: string;
  readonly jsonMode?: boolean;
}

export interface LlmUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedReadTokens: number;
  readonly cachedWriteTokens: number;
}

export interface LlmResponse {
  readonly providerId: string;
  readonly modelId: string;
  readonly text: string;
  readonly stopReason: LlmStopReason;
  readonly usage: LlmUsage;
  readonly providerRequestId?: string;
}

export interface TtsRequest {
  readonly modelId: string;
  readonly voiceId: string;
  readonly text: string;
  readonly outputMimeType: TtsAudioMime;
  readonly sampleRateHz?: number;
}

export interface TtsResponse {
  readonly providerId: string;
  readonly modelId: string;
  readonly audioBytes: Uint8Array;
  readonly mimeType: TtsAudioMime;
  readonly sampleRateHz: number;
  readonly charactersProcessed: number;
  readonly providerRequestId?: string;
}

export interface GenMediaRequest {
  readonly modelId: string;
  readonly kind: GenMediaKind;
  readonly prompt: string;
  readonly durationMs?: number;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly aspectRatio?: "16:9" | "9:16" | "1:1" | "4:5";
  readonly seed?: number;
}

export interface GenMediaJobSubmission {
  readonly providerJobId: string;
  readonly modelId: string;
  readonly status: "queued" | "running";
}

export interface GenMediaJobStatus {
  readonly providerJobId: string;
  readonly modelId: string;
  readonly status: GenMediaJobState;
  readonly outputUrl?: string;
  readonly outputMimeType?: string;
  readonly durationMs?: number;
  readonly failureReason?: string;
}

/** Narrow SOLID interface for stateless LLM providers (`REQ-INT-04`). */
export interface ILLMProvider {
  readonly providerId: string;
  generate(request: LlmRequest, options?: ProviderCallOptions): Promise<LlmResponse>;
}

/** Narrow SOLID interface for stateless TTS providers (`REQ-INT-04`). */
export interface ITTSProvider {
  readonly providerId: string;
  synthesize(request: TtsRequest, options?: ProviderCallOptions): Promise<TtsResponse>;
}

/** Narrow SOLID interface for stateless async Gen-Media providers (`REQ-INT-04`). */
export interface IGenMediaProvider {
  readonly providerId: string;
  submitJob(
    request: GenMediaRequest,
    options?: ProviderCallOptions,
  ): Promise<GenMediaJobSubmission>;
  getJobStatus(
    providerJobId: string,
    modelId: string,
    options?: ProviderCallOptions,
  ): Promise<GenMediaJobStatus>;
  cancelJob(providerJobId: string, modelId: string, options?: ProviderCallOptions): Promise<void>;
}

export interface ModelTierEntry {
  readonly providerId: string;
  readonly modelId: string;
}

export interface AllowedModelEntry {
  readonly capability: ProviderCapability;
  readonly providerId: string;
  readonly modelId: string;
}

export interface PlanRoutingPolicy {
  readonly allowedCapabilities: readonly ProviderCapability[];
  readonly defaultTier: ModelQualityTier;
  readonly qualityTier: ModelQualityTier;
}

export interface ModelRoutingTable {
  readonly freeTierMaxAiRuns: number;
  readonly capabilities: Record<ProviderCapability, Record<ModelQualityTier, ModelTierEntry>>;
  readonly plans: Record<PlanTier, PlanRoutingPolicy>;
  readonly extraAllowedModels: readonly AllowedModelEntry[];
}

export interface ModelRouteRequest {
  readonly capability: ProviderCapability;
  readonly planTier: PlanTier;
  readonly freeRunsUsedThisMonth: number;
  readonly preferQuality?: boolean;
  readonly modelOverride?: ModelTierEntry;
}

export interface ModelRouteDecision {
  readonly providerId: string;
  readonly modelId: string;
  readonly qualityTier: ModelQualityTier;
  readonly isFreeTierRun: boolean;
  readonly remainingFreeRuns?: number;
}
