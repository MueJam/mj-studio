import { ProviderError } from "./errors";
import { executeWithRetry } from "./resilience";
import {
  GenMediaJobStatusSchema,
  GenMediaJobSubmissionSchema,
  GenMediaRequestSchema,
  LlmRequestSchema,
  LlmResponseSchema,
  parseWithProviderError,
  SafeIdentifierSchema,
  TtsRequestSchema,
  TtsResponseSchema,
} from "./schemas";
import {
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_RETRY_MAX_DELAY_MS,
  type GenMediaJobStatus,
  type GenMediaJobSubmission,
  type GenMediaRequest,
  type IGenMediaProvider,
  type ILLMProvider,
  type ITTSProvider,
  type LlmRequest,
  type LlmResponse,
  type ProviderCallOptions,
  type RetryPolicy,
  type TtsRequest,
  type TtsResponse,
} from "./types";

type ScriptedEntry<T> = T | ProviderError;

const NO_RETRY_POLICY: RetryPolicy = {
  maxRetries: 0,
  baseDelayMs: DEFAULT_RETRY_BASE_DELAY_MS,
  maxDelayMs: DEFAULT_RETRY_MAX_DELAY_MS,
};

function takeNext<T>(
  queue: readonly ScriptedEntry<T>[],
  indexRef: { value: number },
  providerId: string,
  label: string,
): T {
  const item = queue[indexRef.value];
  if (item === undefined) {
    throw new ProviderError({
      code: "unsupported",
      providerId,
      retryable: false,
      message: `No scripted mock ${label} remaining at index ${indexRef.value}.`,
    });
  }
  indexRef.value += 1;
  if (item instanceof ProviderError) throw item;
  return item;
}

export interface MockLlmOptions {
  readonly providerId?: string;
  readonly responses: readonly ScriptedEntry<LlmResponse>[];
  readonly retryPolicy?: RetryPolicy;
  readonly sleepFn?: (ms: number) => Promise<void>;
}

/** Deterministic zero-network `ILLMProvider` validating both request and output via Zod. */
export function createMockLlmAdapter(options: MockLlmOptions): ILLMProvider & {
  getCalls(): readonly LlmRequest[];
} {
  const providerId = options.providerId ?? "mock-llm";
  const calls: LlmRequest[] = [];
  const cursor = { value: 0 };
  const retryPolicy = options.retryPolicy ?? NO_RETRY_POLICY;

  return {
    providerId,
    getCalls: () => calls,
    async generate(rawRequest: LlmRequest, callOpts?: ProviderCallOptions): Promise<LlmResponse> {
      const request = parseWithProviderError(
        LlmRequestSchema,
        rawRequest,
        "invalid_request",
        providerId,
        "LlmRequest",
      );
      return executeWithRetry(
        providerId,
        async () => {
          calls.push(request);
          const next = takeNext(options.responses, cursor, providerId, "LLM response");
          return parseWithProviderError(
            LlmResponseSchema,
            next,
            "schema_validation_failed",
            providerId,
            "Mock LlmResponse",
          );
        },
        {
          retryPolicy,
          ...(callOpts?.signal !== undefined ? { callerSignal: callOpts.signal } : {}),
          ...(options.sleepFn !== undefined ? { sleepFn: options.sleepFn } : {}),
        },
      );
    },
  };
}

export interface MockTtsOptions {
  readonly providerId?: string;
  readonly responses: readonly ScriptedEntry<TtsResponse>[];
}

/** Deterministic zero-network `ITTSProvider` validating both request and output via Zod. */
export function createMockTtsAdapter(options: MockTtsOptions): ITTSProvider & {
  getCalls(): readonly TtsRequest[];
} {
  const providerId = options.providerId ?? "mock-tts";
  const calls: TtsRequest[] = [];
  const cursor = { value: 0 };

  return {
    providerId,
    getCalls: () => calls,
    async synthesize(rawRequest: TtsRequest): Promise<TtsResponse> {
      const request = parseWithProviderError(
        TtsRequestSchema,
        rawRequest,
        "invalid_request",
        providerId,
        "TtsRequest",
      );
      calls.push(request);
      const next = takeNext(options.responses, cursor, providerId, "TTS response");
      return parseWithProviderError(
        TtsResponseSchema,
        next,
        "schema_validation_failed",
        providerId,
        "Mock TtsResponse",
      );
    },
  };
}

export interface MockGenMediaCall {
  readonly method: "submitJob" | "getJobStatus" | "cancelJob";
  readonly payload: unknown;
}

export interface MockGenMediaOptions {
  readonly providerId?: string;
  readonly submissions: readonly ScriptedEntry<GenMediaJobSubmission>[];
  readonly statuses: readonly ScriptedEntry<GenMediaJobStatus>[];
}

/** Deterministic zero-network `IGenMediaProvider` validating requests and outputs via Zod. */
export function createMockGenMediaAdapter(options: MockGenMediaOptions): IGenMediaProvider & {
  getCalls(): readonly MockGenMediaCall[];
} {
  const providerId = options.providerId ?? "mock-gen-media";
  const calls: MockGenMediaCall[] = [];
  const subCursor = { value: 0 };
  const statusCursor = { value: 0 };

  return {
    providerId,
    getCalls: () => calls,
    async submitJob(rawRequest: GenMediaRequest): Promise<GenMediaJobSubmission> {
      const request = parseWithProviderError(
        GenMediaRequestSchema,
        rawRequest,
        "invalid_request",
        providerId,
        "GenMediaRequest",
      );
      calls.push({ method: "submitJob", payload: request });
      const next = takeNext(options.submissions, subCursor, providerId, "GenMedia submission");
      return parseWithProviderError(
        GenMediaJobSubmissionSchema,
        next,
        "schema_validation_failed",
        providerId,
        "Mock GenMediaJobSubmission",
      );
    },
    async getJobStatus(rawJobId: string, modelId: string): Promise<GenMediaJobStatus> {
      const jobId = parseWithProviderError(
        SafeIdentifierSchema,
        rawJobId,
        "invalid_request",
        providerId,
        "providerJobId",
      );
      calls.push({ method: "getJobStatus", payload: { jobId, modelId } });
      const next = takeNext(options.statuses, statusCursor, providerId, "GenMedia status");
      return parseWithProviderError(
        GenMediaJobStatusSchema,
        next,
        "schema_validation_failed",
        providerId,
        "Mock GenMediaJobStatus",
      );
    },
    async cancelJob(rawJobId: string, modelId: string): Promise<void> {
      const jobId = parseWithProviderError(
        SafeIdentifierSchema,
        rawJobId,
        "invalid_request",
        providerId,
        "providerJobId",
      );
      calls.push({ method: "cancelJob", payload: { jobId, modelId } });
    },
  };
}
