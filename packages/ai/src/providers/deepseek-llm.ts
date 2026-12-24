import { wrapRedirectErrorFetch } from "./elevenlabs-tts";
import { ProviderError } from "./errors";
import { createOpenAiCompatLlmAdapter, type OpenAiCompatLlmConfig } from "./http-llm";
import type { ILLMProvider, LlmRequest, LlmResponse, ProviderCallOptions } from "./types";

export const DEEPSEEK_DEFAULT_BASE_URL = "https://api.deepseek.com";
export const DEEPSEEK_ALLOWED_HOSTS: ReadonlySet<string> = new Set(["api.deepseek.com"]);

export type ILLM = ILLMProvider;

export interface DeepSeekLlmConfig extends Omit<OpenAiCompatLlmConfig, "providerId" | "baseUrl"> {
  readonly providerId?: string;
  readonly baseUrl?: string;
  /** Required default model ID supplied via runtime configuration (never hardcoded). */
  readonly defaultModelId: string;
}

/**
 * Creates a stateless OpenAI-compatible LLM adapter targeting the configured HTTPS
 * endpoint (`api.deepseek.com` by default). Enforces host allowlist, `redirect: "error"`,
 * bounded JSON responses, timeout, API key redaction, and caller-supplied model IDs.
 */
export function createDeepSeekLlmAdapter(config: DeepSeekLlmConfig): ILLMProvider {
  const providerId = config.providerId ?? "deepseek";
  const defaultModelId = config.defaultModelId.trim();
  if (config.apiKey.trim().length === 0 || defaultModelId.length === 0) {
    throw new ProviderError({
      code: "invalid_request",
      providerId,
      retryable: false,
      message: "LLM provider requires non-empty apiKey and defaultModelId.",
    });
  }

  const allowedHosts = config.allowedHosts ?? DEEPSEEK_ALLOWED_HOSTS;
  const fetchFn = wrapRedirectErrorFetch(providerId, config.fetchFn);
  const inner = createOpenAiCompatLlmAdapter({
    ...config,
    providerId,
    baseUrl: config.baseUrl ?? DEEPSEEK_DEFAULT_BASE_URL,
    allowedHosts,
    fetchFn,
  });

  return {
    providerId: inner.providerId,
    generate(request: LlmRequest, options?: ProviderCallOptions): Promise<LlmResponse> {
      const modelId = request.modelId.trim().length > 0 ? request.modelId : defaultModelId;
      return inner.generate({ ...request, modelId }, options);
    },
  };
}
