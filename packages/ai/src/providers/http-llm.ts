import {
  type BaseHttpAdapterConfig,
  DEFAULT_RETRY_POLICY,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import { executeWithRetry, readBoundedJson, validateProviderUrl } from "./resilience";
import { LlmRequestSchema, parseWithProviderError } from "./schemas";
import {
  type ILLMProvider,
  type LlmRequest,
  type LlmResponse,
  type LlmStopReason,
  MAX_PROVIDER_JSON_BYTES,
  type ProviderCallOptions,
} from "./types";
import { AnthropicMessageResponseSchema, OpenAiChatResponseSchema } from "./wire-schemas";

export interface AnthropicLlmConfig extends BaseHttpAdapterConfig {
  readonly apiVersion?: string;
  readonly maxResponseBytes?: number;
}

export interface OpenAiCompatLlmConfig extends BaseHttpAdapterConfig {
  readonly maxResponseBytes?: number;
}

function mapStopReason(raw: string | null | undefined): LlmStopReason {
  switch (raw) {
    case "end_turn":
    case "stop":
    case "stop_sequence":
      return "stop";
    case "max_tokens":
    case "length":
      return "max_tokens";
    case "content_filter":
      return "content_filter";
    case "tool_use":
    case "tool_calls":
      return "tool_use";
    default:
      return "other";
  }
}

function buildAnthropicPayload(req: LlmRequest): Record<string, unknown> {
  const systemParts: string[] = [];
  const messages: { role: "user" | "assistant"; content: string }[] = [];
  for (const msg of req.messages) {
    if (msg.role === "system") {
      systemParts.push(msg.content);
    } else {
      messages.push({ role: msg.role, content: msg.content });
    }
  }
  const payload: Record<string, unknown> = {
    model: req.modelId,
    max_tokens: req.maxOutputTokens,
    messages,
  };
  if (req.temperature !== undefined) payload.temperature = req.temperature;
  if (systemParts.length > 0) {
    const joined = systemParts.join("\n\n");
    payload.system =
      req.systemPromptCacheKey !== undefined
        ? [{ type: "text", text: joined, cache_control: { type: "ephemeral" } }]
        : joined;
  }
  return payload;
}

function buildOpenAiPayload(req: LlmRequest): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model: req.modelId,
    max_tokens: req.maxOutputTokens,
    messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
  };
  if (req.temperature !== undefined) payload.temperature = req.temperature;
  if (req.jsonMode) payload.response_format = { type: "json_object" };
  return payload;
}

/**
 * Creates a stateless Anthropic-compatible Messages API adapter (`ILLMProvider`).
 * Extracts `role: "system"` into top-level `system` with optional ephemeral cache control.
 */
export function createAnthropicLlmAdapter(config: AnthropicLlmConfig): ILLMProvider {
  const base = validateProviderUrl(config.baseUrl, config.providerId, config.allowedHosts);
  const endpoint = `${base.origin}${base.pathname.replace(/\/+$/, "")}/v1/messages`;
  const apiVersion = config.apiVersion ?? "2023-06-01";
  const maxBytes = config.maxResponseBytes ?? MAX_PROVIDER_JSON_BYTES;
  const retryPolicy = config.retryPolicy ?? DEFAULT_RETRY_POLICY;
  const secrets = [config.apiKey];

  return {
    providerId: config.providerId,
    async generate(rawRequest: LlmRequest, options?: ProviderCallOptions): Promise<LlmResponse> {
      const request = parseWithProviderError(
        LlmRequestSchema,
        rawRequest,
        "invalid_request",
        config.providerId,
        "LlmRequest",
      );
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);
      const headers: Record<string, string> = {
        "content-type": "application/json",
        "x-api-key": config.apiKey,
        "anthropic-version": apiVersion,
      };
      if (options?.idempotencyKey !== undefined) {
        headers["idempotency-key"] = options.idempotencyKey;
      }

      return executeWithRetry(
        config.providerId,
        async () => {
          return performHardenedFetch(
            {
              providerId: config.providerId,
              url: endpoint,
              init: {
                method: "POST",
                headers,
                body: JSON.stringify(buildAnthropicPayload(request)),
              },
              fetchFn: config.fetchFn,
              callerSignal: options?.signal,
              timeoutMs,
              secrets,
              nowFn: config.nowFn,
            },
            async (response) => {
              const json = await readBoundedJson(response, maxBytes, config.providerId);
              const wire = parseWithProviderError(
                AnthropicMessageResponseSchema,
                json,
                "schema_validation_failed",
                config.providerId,
                "Anthropic response",
              );
              const text = wire.content
                .filter((block) => block.type === "text" && typeof block.text === "string")
                .map((block) => block.text ?? "")
                .join("");
              return {
                providerId: config.providerId,
                modelId: wire.model,
                text,
                stopReason: mapStopReason(wire.stop_reason),
                usage: {
                  inputTokens: wire.usage.input_tokens,
                  outputTokens: wire.usage.output_tokens,
                  cachedReadTokens: wire.usage.cache_read_input_tokens ?? 0,
                  cachedWriteTokens: wire.usage.cache_creation_input_tokens ?? 0,
                },
                ...(wire.id !== undefined ? { providerRequestId: wire.id } : {}),
              };
            },
          );
        },
        {
          retryPolicy,
          ...(options?.signal !== undefined ? { callerSignal: options.signal } : {}),
          ...(config.sleepFn !== undefined ? { sleepFn: config.sleepFn } : {}),
          ...(config.randomFn !== undefined ? { randomFn: config.randomFn } : {}),
        },
      );
    },
  };
}

/**
 * Creates a stateless OpenAI-compatible Chat Completions adapter (`ILLMProvider`).
 * Zero hardcoded vendor model IDs — `request.modelId` always comes from caller/router.
 */
export function createOpenAiCompatLlmAdapter(config: OpenAiCompatLlmConfig): ILLMProvider {
  const base = validateProviderUrl(config.baseUrl, config.providerId, config.allowedHosts);
  const endpoint = `${base.origin}${base.pathname.replace(/\/+$/, "")}/v1/chat/completions`;
  const maxBytes = config.maxResponseBytes ?? MAX_PROVIDER_JSON_BYTES;
  const retryPolicy = config.retryPolicy ?? DEFAULT_RETRY_POLICY;
  const secrets = [config.apiKey];

  return {
    providerId: config.providerId,
    async generate(rawRequest: LlmRequest, options?: ProviderCallOptions): Promise<LlmResponse> {
      const request = parseWithProviderError(
        LlmRequestSchema,
        rawRequest,
        "invalid_request",
        config.providerId,
        "LlmRequest",
      );
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);
      const headers: Record<string, string> = {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      };
      if (options?.idempotencyKey !== undefined) {
        headers["idempotency-key"] = options.idempotencyKey;
      }

      return executeWithRetry(
        config.providerId,
        async () => {
          return performHardenedFetch(
            {
              providerId: config.providerId,
              url: endpoint,
              init: {
                method: "POST",
                headers,
                body: JSON.stringify(buildOpenAiPayload(request)),
              },
              fetchFn: config.fetchFn,
              callerSignal: options?.signal,
              timeoutMs,
              secrets,
              nowFn: config.nowFn,
            },
            async (response) => {
              const json = await readBoundedJson(response, maxBytes, config.providerId);
              const wire = parseWithProviderError(
                OpenAiChatResponseSchema,
                json,
                "schema_validation_failed",
                config.providerId,
                "OpenAI-compat response",
              );
              const first = wire.choices[0];
              return {
                providerId: config.providerId,
                modelId: wire.model,
                text: first?.message.content ?? "",
                stopReason: mapStopReason(first?.finish_reason),
                usage: {
                  inputTokens: wire.usage.prompt_tokens,
                  outputTokens: wire.usage.completion_tokens,
                  cachedReadTokens: wire.usage.prompt_tokens_details?.cached_tokens ?? 0,
                  cachedWriteTokens: 0,
                },
                ...(wire.id !== undefined ? { providerRequestId: wire.id } : {}),
              };
            },
          );
        },
        {
          retryPolicy,
          ...(options?.signal !== undefined ? { callerSignal: options.signal } : {}),
          ...(config.sleepFn !== undefined ? { sleepFn: config.sleepFn } : {}),
          ...(config.randomFn !== undefined ? { randomFn: config.randomFn } : {}),
        },
      );
    },
  };
}
