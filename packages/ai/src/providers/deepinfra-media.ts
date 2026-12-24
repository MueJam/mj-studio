import { z } from "zod";
import { wrapRedirectErrorFetch } from "./elevenlabs-tts";
import { ProviderError } from "./errors";
import {
  type BaseHttpAdapterConfig,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import { readBoundedJson, validateProviderUrl } from "./resilience";
import { GenMediaRequestSchema, parseWithProviderError } from "./schemas";
import {
  type GenMediaJobStatus,
  type GenMediaJobSubmission,
  type GenMediaRequest,
  type IGenMediaProvider,
  MAX_PROVIDER_JSON_BYTES,
  type ProviderCallOptions,
} from "./types";

export const DEEPINFRA_DEFAULT_BASE_URL = "https://api.deepinfra.com";
export const DEEPINFRA_ALLOWED_HOSTS: ReadonlySet<string> = new Set(["api.deepinfra.com"]);

export type IGenMedia = IGenMediaProvider;

export interface VisionAnalyzeRequest {
  readonly modelId?: string;
  readonly prompt: string;
  readonly imageUrl: string;
  readonly maxOutputTokens?: number;
}

export interface VisionAnalyzeResponse {
  readonly providerId: string;
  readonly modelId: string;
  readonly text: string;
  readonly providerRequestId?: string;
}

export interface DeepInfraMediaConfig
  extends Omit<BaseHttpAdapterConfig, "providerId" | "baseUrl"> {
  readonly providerId?: string;
  readonly baseUrl?: string;
  readonly defaultModelId: string;
  readonly defaultVisionModelId?: string;
  readonly allowedOutputHosts?: ReadonlySet<string>;
  readonly maxResponseBytes?: number;
}

export interface IDeepInfraMediaProvider extends IGenMediaProvider {
  analyzeImage(
    request: VisionAnalyzeRequest,
    options?: ProviderCallOptions,
  ): Promise<VisionAnalyzeResponse>;
}

const ImageGenResponseSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  data: z
    .array(
      z.object({
        url: z.string().min(1).optional(),
        b64_json: z.string().min(1).optional(),
      }),
    )
    .min(1),
});

const VisionResponseSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  model: z.string().min(1).max(128).optional(),
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string() }),
      }),
    )
    .min(1),
});

const VisionRequestSchema = z
  .object({
    modelId: z.string().trim().min(1).max(128).optional(),
    prompt: z.string().trim().min(1).max(2_000),
    imageUrl: z.string().trim().min(1).max(2_048),
    maxOutputTokens: z.number().int().min(1).max(4_096).default(512),
  })
  .strict();

function resolveDimensions(req: GenMediaRequest): { width: number; height: number } {
  if (req.widthPx && req.heightPx) return { width: req.widthPx, height: req.heightPx };
  switch (req.aspectRatio) {
    case "9:16":
      return { width: 720, height: 1_280 };
    case "1:1":
      return { width: 1_024, height: 1_024 };
    case "4:5":
      return { width: 896, height: 1_120 };
    default:
      return { width: 1_280, height: 720 };
  }
}

/**
 * Creates a stateless DeepInfra media adapter implementing `IGenMediaProvider` plus
 * HTTPS-validated vision analysis. Enforces host allowlist, `redirect: "error"`,
 * bounded JSON responses, timeout, API key redaction, and caller-supplied model IDs.
 */
export function createDeepInfraMediaAdapter(config: DeepInfraMediaConfig): IDeepInfraMediaProvider {
  const providerId = config.providerId ?? "deepinfra";
  const defaultModelId = config.defaultModelId.trim();
  if (config.apiKey.trim().length === 0 || defaultModelId.length === 0) {
    throw new ProviderError({
      code: "invalid_request",
      providerId,
      retryable: false,
      message: "Media provider requires non-empty apiKey and defaultModelId.",
    });
  }
  const allowedHosts = config.allowedHosts ?? DEEPINFRA_ALLOWED_HOSTS;
  const base = validateProviderUrl(
    config.baseUrl ?? DEEPINFRA_DEFAULT_BASE_URL,
    providerId,
    allowedHosts,
  );
  const root = `${base.origin}${base.pathname.replace(/\/+$/, "")}`;
  const maxBytes = config.maxResponseBytes ?? MAX_PROVIDER_JSON_BYTES;
  const fetchFn = wrapRedirectErrorFetch(providerId, config.fetchFn);
  const secrets = [config.apiKey];
  const jobs = new Map<string, GenMediaJobStatus>();

  return {
    providerId,

    async submitJob(
      rawRequest: GenMediaRequest,
      options?: ProviderCallOptions,
    ): Promise<GenMediaJobSubmission> {
      const reqWithModel: GenMediaRequest = {
        ...rawRequest,
        modelId: rawRequest.modelId.trim().length > 0 ? rawRequest.modelId : defaultModelId,
      };
      const req = parseWithProviderError(
        GenMediaRequestSchema,
        reqWithModel,
        "invalid_request",
        providerId,
        "GenMediaRequest",
      );
      const dims = resolveDimensions(req);
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);

      return performHardenedFetch(
        {
          providerId,
          url: `${root}/v1/openai/images/generations`,
          init: {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
              model: req.modelId,
              prompt: req.prompt,
              size: `${dims.width}x${dims.height}`,
              n: 1,
            }),
          },
          fetchFn,
          callerSignal: options?.signal,
          timeoutMs,
          secrets,
          nowFn: config.nowFn,
        },
        async (response) => {
          const json = await readBoundedJson(response, maxBytes, providerId);
          const wire = parseWithProviderError(
            ImageGenResponseSchema,
            json,
            "schema_validation_failed",
            providerId,
            "DeepInfra image response",
          );
          const first = wire.data[0];
          let outputUrl: string | undefined;
          if (first?.url !== undefined) {
            outputUrl = validateProviderUrl(first.url, providerId, config.allowedOutputHosts).href;
          }
          const jobId = wire.id ?? `di-${Date.now().toString(36)}-${jobs.size + 1}`;
          jobs.set(jobId, {
            providerJobId: jobId,
            modelId: req.modelId,
            status: "succeeded",
            ...(outputUrl !== undefined ? { outputUrl, outputMimeType: "image/png" } : {}),
          });
          return { providerJobId: jobId, modelId: req.modelId, status: "running" };
        },
      );
    },

    async getJobStatus(providerJobId: string, modelId: string): Promise<GenMediaJobStatus> {
      const existing = jobs.get(providerJobId);
      if (existing !== undefined) return existing;
      return {
        providerJobId,
        modelId,
        status: "failed",
        failureReason: "Job not found in adapter state.",
      };
    },

    async cancelJob(providerJobId: string): Promise<void> {
      jobs.delete(providerJobId);
    },

    async analyzeImage(
      rawRequest: VisionAnalyzeRequest,
      options?: ProviderCallOptions,
    ): Promise<VisionAnalyzeResponse> {
      const req = parseWithProviderError(
        VisionRequestSchema,
        rawRequest,
        "invalid_request",
        providerId,
        "VisionAnalyzeRequest",
      );
      validateProviderUrl(req.imageUrl, providerId, config.allowedOutputHosts);
      const modelId = req.modelId ?? config.defaultVisionModelId ?? defaultModelId;
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);

      return performHardenedFetch(
        {
          providerId,
          url: `${root}/v1/openai/chat/completions`,
          init: {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
              model: modelId,
              max_tokens: req.maxOutputTokens,
              messages: [
                {
                  role: "user",
                  content: [
                    { type: "text", text: req.prompt },
                    { type: "image_url", image_url: { url: req.imageUrl } },
                  ],
                },
              ],
            }),
          },
          fetchFn,
          callerSignal: options?.signal,
          timeoutMs,
          secrets,
          nowFn: config.nowFn,
        },
        async (response) => {
          const json = await readBoundedJson(response, maxBytes, providerId);
          const wire = parseWithProviderError(
            VisionResponseSchema,
            json,
            "schema_validation_failed",
            providerId,
            "DeepInfra vision response",
          );
          const first = wire.choices[0];
          const reqId = wire.id ?? response.headers.get("x-request-id")?.trim();
          return {
            providerId,
            modelId: wire.model ?? modelId,
            text: first?.message.content ?? "",
            ...(reqId ? { providerRequestId: reqId } : {}),
          };
        },
      );
    },
  };
}
