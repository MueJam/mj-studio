import { ProviderError } from "./errors";
import {
  type BaseHttpAdapterConfig,
  DEFAULT_RETRY_POLICY,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import {
  executeWithRetry,
  normalizeContentType,
  readBoundedBytes,
  validateProviderUrl,
} from "./resilience";
import { parseWithProviderError, TtsRequestSchema } from "./schemas";
import {
  ALLOWED_TTS_MIMES,
  DEFAULT_MAX_TTS_AUDIO_BYTES,
  type ITTSProvider,
  type ProviderCallOptions,
  type TtsAudioMime,
  type TtsRequest,
  type TtsResponse,
} from "./types";

const DEFAULT_TTS_SAMPLE_RATE_HZ = 48_000;
const ALLOWED_MIME_SET: ReadonlySet<string> = new Set<string>(ALLOWED_TTS_MIMES);

export interface HttpTtsConfig extends BaseHttpAdapterConfig {
  readonly authHeaderMode?: "xi-api-key" | "bearer";
  readonly maxAudioBytes?: number;
  readonly defaultSampleRateHz?: number;
}

function buildAuthHeaders(config: HttpTtsConfig): Record<string, string> {
  const mode = config.authHeaderMode ?? "xi-api-key";
  if (mode === "bearer") {
    return {
      "content-type": "application/json",
      authorization: `Bearer ${config.apiKey}`,
    };
  }
  return {
    "content-type": "application/json",
    "xi-api-key": config.apiKey,
  };
}

function isAllowedTtsMime(mime: string | null): mime is TtsAudioMime {
  return mime !== null && ALLOWED_MIME_SET.has(mime);
}

function buildTtsRequestBody(request: TtsRequest): string {
  const payload: Record<string, unknown> = {
    model_id: request.modelId,
    text: request.text,
    output_format: request.outputMimeType,
  };
  if (request.sampleRateHz !== undefined) {
    payload.sample_rate_hz = request.sampleRateHz;
  }
  return JSON.stringify(payload);
}

function buildTtsResponse(
  providerId: string,
  request: TtsRequest,
  mime: TtsAudioMime,
  audioBytes: Uint8Array,
  defaultSampleRateHz: number | undefined,
  requestId: string | null,
): TtsResponse {
  const trimmedRequestId = requestId?.trim() ?? "";
  return {
    providerId,
    modelId: request.modelId,
    audioBytes,
    mimeType: mime,
    sampleRateHz: request.sampleRateHz ?? defaultSampleRateHz ?? DEFAULT_TTS_SAMPLE_RATE_HZ,
    charactersProcessed: request.text.length,
    ...(trimmedRequestId.length > 0 ? { providerRequestId: trimmedRequestId } : {}),
  };
}

/**
 * Creates a stateless HTTP Text-to-Speech adapter (`ITTSProvider`).
 * Enforces `SafeIdentifierSchema` on `voiceId`, strips MIME parameters before checking
 * `ALLOWED_TTS_MIMES`, and streams audio through a hard byte cap.
 */
export function createHttpTtsAdapter(config: HttpTtsConfig): ITTSProvider {
  const base = validateProviderUrl(config.baseUrl, config.providerId, config.allowedHosts);
  const basePath = base.pathname.replace(/\/+$/, "");
  const maxAudioBytes = config.maxAudioBytes ?? DEFAULT_MAX_TTS_AUDIO_BYTES;
  const retryPolicy = config.retryPolicy ?? DEFAULT_RETRY_POLICY;
  const secrets = [config.apiKey];

  return {
    providerId: config.providerId,
    async synthesize(rawRequest: TtsRequest, options?: ProviderCallOptions): Promise<TtsResponse> {
      const request = parseWithProviderError(
        TtsRequestSchema,
        rawRequest,
        "invalid_request",
        config.providerId,
        "TtsRequest",
      );
      const endpoint = `${base.origin}${basePath}/v1/text-to-speech/${encodeURIComponent(request.voiceId)}`;
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);
      const headers = buildAuthHeaders(config);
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
                body: buildTtsRequestBody(request),
              },
              fetchFn: config.fetchFn,
              callerSignal: options?.signal,
              timeoutMs,
              secrets,
              nowFn: config.nowFn,
            },
            async (response) => {
              const mime = normalizeContentType(response.headers.get("content-type"));
              if (!isAllowedTtsMime(mime)) {
                await response.body?.cancel();
                throw new ProviderError({
                  code: "invalid_content_type",
                  providerId: config.providerId,
                  retryable: false,
                  message: `Unsupported TTS content type "${mime ?? "missing"}".`,
                });
              }
              const audioBytes = await readBoundedBytes(response, maxAudioBytes, config.providerId);
              if (audioBytes.byteLength === 0) {
                throw new ProviderError({
                  code: "schema_validation_failed",
                  providerId: config.providerId,
                  retryable: false,
                  message: "TTS provider returned empty audio body.",
                });
              }
              return buildTtsResponse(
                config.providerId,
                request,
                mime,
                audioBytes,
                config.defaultSampleRateHz,
                response.headers.get("x-request-id"),
              );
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
