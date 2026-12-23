import { z } from "zod";
import { ProviderError } from "./errors";
import {
  ALLOWED_TTS_MIMES,
  FREE_TIER_MONTHLY_AI_RUNS,
  type ILLMProvider,
  type LlmRequest,
  type LlmResponse,
  MAX_GEN_MEDIA_PROMPT_CHARS,
  MAX_LLM_MESSAGE_CHARS,
  MAX_LLM_MESSAGES,
  MAX_LLM_OUTPUT_TOKENS,
  MAX_TTS_TEXT_CHARS,
  type ModelQualityTier,
  type ProviderCallOptions,
  type ProviderCapability,
} from "./types";

/** Rejects path separators, traversal dots, query markers, and whitespace. */
export const SAFE_IDENTIFIER_REGEX = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export const SafeIdentifierSchema = z
  .string()
  .regex(SAFE_IDENTIFIER_REGEX, "must be a safe identifier (no slashes, spaces, or traversal)")
  .refine((val) => !val.includes(".."), "must not contain '..' traversal sequences");

const NonEmptyNoWhitespaceSchema = z
  .string()
  .min(1)
  .max(128)
  .refine((val) => val.trim() === val && !/\s/.test(val), "must not contain whitespace");

export const PlanTierSchema = z.enum(["free", "creator", "pro", "studio"]);
export const ProviderCapabilitySchema = z.enum(["llm", "tts", "gen_media"]);
export const ModelQualityTierSchema = z.enum(["fast", "standard", "frontier"]);

export const ModelTierEntrySchema = z.object({
  providerId: NonEmptyNoWhitespaceSchema,
  modelId: NonEmptyNoWhitespaceSchema,
});

export const AllowedModelEntrySchema = z.object({
  capability: ProviderCapabilitySchema,
  providerId: NonEmptyNoWhitespaceSchema,
  modelId: NonEmptyNoWhitespaceSchema,
});

const CapabilityTiersSchema = z.object({
  fast: ModelTierEntrySchema,
  standard: ModelTierEntrySchema,
  frontier: ModelTierEntrySchema,
});

const PlanRoutingPolicySchema = z.object({
  allowedCapabilities: z.array(ProviderCapabilitySchema).min(1),
  defaultTier: ModelQualityTierSchema,
  qualityTier: ModelQualityTierSchema,
});

interface MutablePlanRoutingPolicy {
  allowedCapabilities: ProviderCapability[];
  defaultTier: ModelQualityTier;
  qualityTier: ModelQualityTier;
}

const DEFAULT_PLANS: Record<"free" | "creator" | "pro" | "studio", MutablePlanRoutingPolicy> = {
  free: { allowedCapabilities: ["llm"], defaultTier: "fast", qualityTier: "fast" },
  creator: {
    allowedCapabilities: ["llm", "tts", "gen_media"],
    defaultTier: "standard",
    qualityTier: "standard",
  },
  pro: {
    allowedCapabilities: ["llm", "tts", "gen_media"],
    defaultTier: "standard",
    qualityTier: "frontier",
  },
  studio: {
    allowedCapabilities: ["llm", "tts", "gen_media"],
    defaultTier: "frontier",
    qualityTier: "frontier",
  },
};

export const ModelRoutingTableSchema = z.object({
  freeTierMaxAiRuns: z.number().int().min(0).max(1_000).default(FREE_TIER_MONTHLY_AI_RUNS),
  capabilities: z.object({
    llm: CapabilityTiersSchema,
    tts: CapabilityTiersSchema,
    gen_media: CapabilityTiersSchema,
  }),
  plans: z
    .object({
      free: PlanRoutingPolicySchema.default(DEFAULT_PLANS.free),
      creator: PlanRoutingPolicySchema.default(DEFAULT_PLANS.creator),
      pro: PlanRoutingPolicySchema.default(DEFAULT_PLANS.pro),
      studio: PlanRoutingPolicySchema.default(DEFAULT_PLANS.studio),
    })
    .default(DEFAULT_PLANS),
  extraAllowedModels: z.array(AllowedModelEntrySchema).default([]),
});

export const LlmMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string().min(1).max(MAX_LLM_MESSAGE_CHARS),
});

export const LlmRequestSchema = z.object({
  modelId: NonEmptyNoWhitespaceSchema,
  messages: z.array(LlmMessageSchema).min(1).max(MAX_LLM_MESSAGES),
  maxOutputTokens: z.number().int().min(1).max(MAX_LLM_OUTPUT_TOKENS),
  temperature: z.number().finite().min(0).max(2).optional(),
  systemPromptCacheKey: z.string().min(1).max(128).optional(),
  jsonMode: z.boolean().optional(),
});

export const LlmUsageSchema = z.object({
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  cachedReadTokens: z.number().int().min(0),
  cachedWriteTokens: z.number().int().min(0),
});

export const LlmResponseSchema = z.object({
  providerId: NonEmptyNoWhitespaceSchema,
  modelId: NonEmptyNoWhitespaceSchema,
  text: z.string(),
  stopReason: z.enum(["stop", "max_tokens", "content_filter", "tool_use", "other"]),
  usage: LlmUsageSchema,
  providerRequestId: z.string().min(1).max(128).optional(),
});

export const TtsRequestSchema = z.object({
  modelId: NonEmptyNoWhitespaceSchema,
  voiceId: SafeIdentifierSchema,
  text: z.string().min(1).max(MAX_TTS_TEXT_CHARS),
  outputMimeType: z.enum(ALLOWED_TTS_MIMES),
  sampleRateHz: z.number().int().min(8_000).max(96_000).optional(),
});

export const TtsResponseSchema = z.object({
  providerId: NonEmptyNoWhitespaceSchema,
  modelId: NonEmptyNoWhitespaceSchema,
  audioBytes: z
    .instanceof(Uint8Array)
    .refine((b) => b.byteLength > 0, "audioBytes must not be empty"),
  mimeType: z.enum(ALLOWED_TTS_MIMES),
  sampleRateHz: z.number().int().min(8_000).max(96_000),
  charactersProcessed: z.number().int().min(0),
  providerRequestId: z.string().min(1).max(128).optional(),
});

export const GenMediaRequestSchema = z.object({
  modelId: NonEmptyNoWhitespaceSchema,
  kind: z.enum(["video", "image", "audio"]),
  prompt: z.string().min(1).max(MAX_GEN_MEDIA_PROMPT_CHARS),
  durationMs: z.number().int().min(100).max(600_000).optional(),
  widthPx: z.number().int().min(64).max(4_096).optional(),
  heightPx: z.number().int().min(64).max(4_096).optional(),
  aspectRatio: z.enum(["16:9", "9:16", "1:1", "4:5"]).optional(),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});

export const GenMediaJobSubmissionSchema = z.object({
  providerJobId: SafeIdentifierSchema,
  modelId: NonEmptyNoWhitespaceSchema,
  status: z.enum(["queued", "running"]),
});

const HttpsOutputUrlSchema = z
  .string()
  .url()
  .refine((raw) => raw.startsWith("https://"), "outputUrl must use https://");

export const GenMediaJobStatusSchema = z.object({
  providerJobId: SafeIdentifierSchema,
  modelId: NonEmptyNoWhitespaceSchema,
  status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
  outputUrl: HttpsOutputUrlSchema.optional(),
  outputMimeType: z.string().min(1).max(128).optional(),
  durationMs: z.number().int().min(0).max(600_000).optional(),
  failureReason: z.string().max(1_024).optional(),
});

/** Parses input strictly through Zod and maps failures to a non-retryable `ProviderError`. */
export function parseWithProviderError<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: unknown,
  code: "invalid_request" | "schema_validation_failed",
  providerId: string,
  contextLabel: string,
): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const summary = result.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
    .join("; ");
  throw new ProviderError({
    code,
    providerId,
    retryable: false,
    message: `${contextLabel} validation failed: ${summary}`,
  });
}

/**
 * ISP helper: calls `ILLMProvider.generate()` and validates strict JSON output with Zod.
 * Keeps `ILLMProvider` minimal while enforcing runtime trust-boundary parsing.
 */
export async function executeStructuredLlm<T>(
  provider: ILLMProvider,
  request: LlmRequest,
  outputSchema: z.ZodType<T, z.ZodTypeDef, unknown>,
  options?: ProviderCallOptions,
): Promise<{ readonly data: T; readonly response: LlmResponse }> {
  const response = await provider.generate(request, options);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(response.text);
  } catch (err) {
    throw new ProviderError({
      code: "schema_validation_failed",
      providerId: provider.providerId,
      retryable: false,
      message: "LLM response was not valid JSON.",
      cause: err,
    });
  }
  const data = parseWithProviderError(
    outputSchema,
    parsedJson,
    "schema_validation_failed",
    provider.providerId,
    "Structured LLM output",
  );
  return { data, response };
}
