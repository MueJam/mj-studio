import { redactSecrets } from "./errors";
import {
  type BaseHttpAdapterConfig,
  DEFAULT_RETRY_POLICY,
  performHardenedFetch,
  resolveTimeoutMs,
} from "./http-transport";
import { executeWithRetry, readBoundedJson, validateProviderUrl } from "./resilience";
import { GenMediaRequestSchema, parseWithProviderError, SafeIdentifierSchema } from "./schemas";
import {
  type GenMediaJobStatus,
  type GenMediaJobSubmission,
  type GenMediaRequest,
  type IGenMediaProvider,
  MAX_PROVIDER_JSON_BYTES,
  type ProviderCallOptions,
} from "./types";
import { GenMediaQueueStatusSchema, GenMediaQueueSubmitSchema } from "./wire-schemas";

export interface HttpGenMediaConfig extends BaseHttpAdapterConfig {
  readonly allowedOutputHosts?: ReadonlySet<string>;
  readonly maxResponseBytes?: number;
}

function buildSubmitPayload(request: GenMediaRequest): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model_id: request.modelId,
    kind: request.kind,
    prompt: request.prompt,
  };
  if (request.durationMs !== undefined) payload.duration_ms = request.durationMs;
  if (request.widthPx !== undefined) payload.width_px = request.widthPx;
  if (request.heightPx !== undefined) payload.height_px = request.heightPx;
  if (request.aspectRatio !== undefined) payload.aspect_ratio = request.aspectRatio;
  if (request.seed !== undefined) payload.seed = request.seed;
  return payload;
}

function mapQueueStatus(
  jobId: string,
  modelId: string,
  wire: {
    status: GenMediaJobStatus["status"];
    output_url?: string | undefined;
    output_mime_type?: string | undefined;
    duration_ms?: number | undefined;
    error?: string | undefined;
  },
  secrets: readonly string[],
): GenMediaJobStatus {
  const result: {
    providerJobId: string;
    modelId: string;
    status: GenMediaJobStatus["status"];
    outputUrl?: string;
    outputMimeType?: string;
    durationMs?: number;
    failureReason?: string;
  } = {
    providerJobId: jobId,
    modelId,
    status: wire.status,
  };
  if (wire.output_url !== undefined) result.outputUrl = wire.output_url;
  if (wire.output_mime_type !== undefined) result.outputMimeType = wire.output_mime_type;
  if (wire.duration_ms !== undefined) result.durationMs = wire.duration_ms;
  if (wire.error !== undefined) result.failureReason = redactSecrets(wire.error, secrets);
  return result;
}

/**
 * Creates a stateless queue-based Gen-Media HTTP adapter (`IGenMediaProvider`).
 * Guards `submitJob()` against duplicate billing retries when `idempotencyKey` is absent
 * (only retrying `429`/`503`), and validates returned `outputUrl` against HTTPS + allowlist.
 */
export function createHttpGenMediaAdapter(config: HttpGenMediaConfig): IGenMediaProvider {
  const base = validateProviderUrl(config.baseUrl, config.providerId, config.allowedHosts);
  const root = `${base.origin}${base.pathname.replace(/\/+$/, "")}`;
  const maxBytes = config.maxResponseBytes ?? MAX_PROVIDER_JSON_BYTES;
  const retryPolicy = config.retryPolicy ?? DEFAULT_RETRY_POLICY;
  const secrets = [config.apiKey];

  const buildRetryOptions = (
    options: ProviderCallOptions | undefined,
    retryMode: "idempotent" | "submit_without_key",
  ) => ({
    retryPolicy,
    retryMode,
    ...(options?.signal !== undefined ? { callerSignal: options.signal } : {}),
    ...(config.sleepFn !== undefined ? { sleepFn: config.sleepFn } : {}),
    ...(config.randomFn !== undefined ? { randomFn: config.randomFn } : {}),
  });

  return {
    providerId: config.providerId,

    async submitJob(
      rawRequest: GenMediaRequest,
      options?: ProviderCallOptions,
    ): Promise<GenMediaJobSubmission> {
      const request = parseWithProviderError(
        GenMediaRequestSchema,
        rawRequest,
        "invalid_request",
        config.providerId,
        "GenMediaRequest",
      );
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);
      const headers: Record<string, string> = {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      };
      if (options?.idempotencyKey !== undefined) {
        headers["idempotency-key"] = options.idempotencyKey;
      }
      const retryMode = options?.idempotencyKey !== undefined ? "idempotent" : "submit_without_key";

      return executeWithRetry(
        config.providerId,
        async () => {
          return performHardenedFetch(
            {
              providerId: config.providerId,
              url: `${root}/v1/jobs`,
              init: {
                method: "POST",
                headers,
                body: JSON.stringify(buildSubmitPayload(request)),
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
                GenMediaQueueSubmitSchema,
                json,
                "schema_validation_failed",
                config.providerId,
                "GenMedia submit response",
              );
              return {
                providerJobId: wire.job_id,
                modelId: request.modelId,
                status: wire.status,
              };
            },
          );
        },
        buildRetryOptions(options, retryMode),
      );
    },

    async getJobStatus(
      rawJobId: string,
      modelId: string,
      options?: ProviderCallOptions,
    ): Promise<GenMediaJobStatus> {
      const jobId = parseWithProviderError(
        SafeIdentifierSchema,
        rawJobId,
        "invalid_request",
        config.providerId,
        "providerJobId",
      );
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);

      return executeWithRetry(
        config.providerId,
        async () => {
          return performHardenedFetch(
            {
              providerId: config.providerId,
              url: `${root}/v1/jobs/status/${encodeURIComponent(jobId)}`,
              init: {
                method: "GET",
                headers: { authorization: `Bearer ${config.apiKey}` },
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
                GenMediaQueueStatusSchema,
                json,
                "schema_validation_failed",
                config.providerId,
                "GenMedia status response",
              );
              if (wire.output_url !== undefined) {
                validateProviderUrl(wire.output_url, config.providerId, config.allowedOutputHosts);
              }
              return mapQueueStatus(jobId, modelId, wire, secrets);
            },
          );
        },
        buildRetryOptions(options, "idempotent"),
      );
    },

    async cancelJob(
      rawJobId: string,
      _modelId: string,
      options?: ProviderCallOptions,
    ): Promise<void> {
      const jobId = parseWithProviderError(
        SafeIdentifierSchema,
        rawJobId,
        "invalid_request",
        config.providerId,
        "providerJobId",
      );
      const timeoutMs = resolveTimeoutMs(options, config.timeoutMs);

      await executeWithRetry(
        config.providerId,
        async () => {
          await performHardenedFetch(
            {
              providerId: config.providerId,
              url: `${root}/v1/jobs/${encodeURIComponent(jobId)}/cancel`,
              init: {
                method: "POST",
                headers: { authorization: `Bearer ${config.apiKey}` },
              },
              fetchFn: config.fetchFn,
              callerSignal: options?.signal,
              timeoutMs,
              secrets,
              nowFn: config.nowFn,
            },
            async (response) => {
              await response.body?.cancel();
            },
          );
        },
        buildRetryOptions(options, "idempotent"),
      );
    },
  };
}
