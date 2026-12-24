import { z } from "zod";
import { wrapRedirectErrorFetch } from "./elevenlabs-tts";
import { ProviderError } from "./errors";
import {
  type BaseHttpAdapterConfig,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import { normalizeContentType, readBoundedBytes, validateProviderUrl } from "./resilience";
import { parseWithProviderError } from "./schemas";
import {
  ALLOWED_TTS_MIMES,
  DEFAULT_MAX_TTS_AUDIO_BYTES,
  type ProviderCallOptions,
  type TtsAudioMime,
} from "./types";

export const SFX_MINT_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "api.elevenlabs.io",
  "api.deepinfra.com",
]);

export const MAX_SFX_PROMPT_CHARS = 500;
export const MAX_SFX_DURATION_MS = 22_000;
export const MIN_SFX_DURATION_MS = 500;

const ALLOWED_AUDIO_MIMES: ReadonlySet<string> = new Set<string>(ALLOWED_TTS_MIMES);

export interface SfxMintRequest {
  readonly prompt: string;
  readonly modelId?: string;
  readonly durationMs?: number;
  readonly promptInfluence?: number;
  readonly outputMimeType?: TtsAudioMime;
}

export interface SfxMintResponse {
  readonly providerId: string;
  readonly modelId: string;
  readonly audioBytes: Uint8Array;
  readonly mimeType: TtsAudioMime;
  readonly durationMs: number;
  readonly providerRequestId?: string;
}

export interface SfxMintConfig extends Omit<BaseHttpAdapterConfig, "providerId"> {
  readonly providerId?: string;
  readonly defaultModelId: string;
  readonly maxAudioBytes?: number;
}

export interface ISfxMintProvider {
  readonly providerId: string;
  mint(request: SfxMintRequest, options?: ProviderCallOptions): Promise<SfxMintResponse>;
}

const SfxMintRequestSchema = z
  .object({
    prompt: z.string().trim().min(1).max(MAX_SFX_PROMPT_CHARS),
    modelId: z.string().trim().min(1).max(128).optional(),
    durationMs: z.number().int().min(MIN_SFX_DURATION_MS).max(MAX_SFX_DURATION_MS).default(3_000),
    promptInfluence: z.number().min(0).max(1).optional(),
    outputMimeType: z.enum(ALLOWED_TTS_MIMES).default("audio/mpeg"),
  })
  .strict();

function resolveMime(
  header: string | null,
  fallback: TtsAudioMime,
  providerId: string,
): TtsAudioMime {
  const normalized = normalizeContentType(header);
  if (normalized === null) return fallback;
  if (ALLOWED_AUDIO_MIMES.has(normalized)) return normalized as TtsAudioMime;
  throw new ProviderError({
    code: "invalid_content_type",
    providerId,
    retryable: false,
    message: `SFX provider returned unsupported content-type "${normalized}".`,
  });
}

/**
 * Creates a stateless HTTPS-only sound-effects generation adapter (`REQ-SEC-03`).
 * Enforces host allowlist, `redirect: "error"`, bounded audio size, timeout, API key
 * redaction, and caller-supplied model IDs (zero hardcoded vendor model prefixes).
 */
export function createSfxMintAdapter(config: SfxMintConfig): ISfxMintProvider {
  const providerId = config.providerId ?? "sfx-mint";
  const defaultModelId = config.defaultModelId.trim();
  if (config.apiKey.trim().length === 0 || defaultModelId.length === 0) {
    throw new ProviderError({
      code: "invalid_request",
      providerId,
      retryable: false,
      message: "SFX provider requires non-empty apiKey and defaultModelId.",
    });
  }
  const allowedHosts = config.allowedHosts ?? SFX_MINT_ALLOWED_HOSTS;
  const base = validateProviderUrl(config.baseUrl, providerId, allowedHosts);
  const endpoint = `${base.origin}${base.pathname.replace(/\/+$/, "")}/sound-generation`;
  const maxAudioBytes = config.maxAudioBytes ?? DEFAULT_MAX_TTS_AUDIO_BYTES;
  const fetchFn = wrapRedirectErrorFetch(providerId, config.fetchFn);
  const secrets = [config.apiKey];

  return {
    providerId,
    async mint(
      rawRequest: SfxMintRequest,
      options?: ProviderCallOptions,
    ): Promise<SfxMintResponse> {
      const req = parseWithProviderError(
        SfxMintRequestSchema,
        rawRequest,
        "invalid_request",
        providerId,
        "SfxMintRequest",
      );
      const modelId = req.modelId ?? defaultModelId;
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);
      const headers: Record<string, string> = {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
        accept: req.outputMimeType,
      };
      if (options?.idempotencyKey !== undefined) {
        headers["idempotency-key"] = options.idempotencyKey;
      }
      const payload: Record<string, unknown> = {
        model_id: modelId,
        text: req.prompt,
        duration_seconds: req.durationMs / 1_000,
      };
      if (req.promptInfluence !== undefined) {
        payload.prompt_influence = req.promptInfluence;
      }

      return performHardenedFetch(
        {
          providerId,
          url: endpoint,
          init: { method: "POST", headers, body: JSON.stringify(payload) },
          fetchFn,
          callerSignal: options?.signal,
          timeoutMs,
          secrets,
          nowFn: config.nowFn,
        },
        async (response) => {
          const mimeType = resolveMime(
            response.headers.get("content-type"),
            req.outputMimeType,
            providerId,
          );
          const audioBytes = await readBoundedBytes(response, maxAudioBytes, providerId);
          if (audioBytes.byteLength === 0) {
            throw new ProviderError({
              code: "schema_validation_failed",
              providerId,
              retryable: false,
              message: "SFX provider returned empty audio payload.",
            });
          }
          const reqId = response.headers.get("x-request-id")?.trim();
          return {
            providerId,
            modelId,
            audioBytes,
            mimeType,
            durationMs: req.durationMs,
            ...(reqId ? { providerRequestId: reqId } : {}),
          };
        },
      );
    },
  };
}
