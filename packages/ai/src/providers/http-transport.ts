import { ProviderError, redactSecrets } from "./errors";
import { buildHttpStatusError, composeAbortSignal, parseRetryAfterMs } from "./resilience";
import {
  DEFAULT_MAX_RETRY_ATTEMPTS,
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_RETRY_MAX_DELAY_MS,
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  type ProviderCallOptions,
  type ProviderFetchFn,
  type RetryPolicy,
} from "./types";

const MAX_ERROR_SNIPPET_BYTES = 512;
const MAX_SECRET_OVERLAP_BYTES = 1_024;

export interface BaseHttpAdapterConfig {
  readonly providerId: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly fetchFn?: ProviderFetchFn;
  readonly allowedHosts?: ReadonlySet<string>;
  readonly retryPolicy?: RetryPolicy;
  readonly timeoutMs?: number;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly randomFn?: () => number;
  readonly nowFn?: () => number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxRetries: DEFAULT_MAX_RETRY_ATTEMPTS,
  baseDelayMs: DEFAULT_RETRY_BASE_DELAY_MS,
  maxDelayMs: DEFAULT_RETRY_MAX_DELAY_MS,
};

export function resolveTimeoutMs(
  options: ProviderCallOptions | undefined,
  defaultTimeoutMs: number | undefined,
): number {
  const raw = options?.timeoutMs ?? defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  return Math.min(Math.max(100, Math.trunc(raw)), MAX_TIMEOUT_MS);
}

function concatPrefixChunks(
  chunks: readonly Uint8Array[],
  totalBytes: number,
  maxBytes: number,
): Uint8Array {
  const size = Math.min(totalBytes, maxBytes);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    const remaining = size - offset;
    if (remaining <= 0) break;
    const take = Math.min(chunk.byteLength, remaining);
    out.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return out;
}

async function readBoundedPrefixText(response: Response, maxBytes: number): Promise<string> {
  const body = response.body;
  if (body === null) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      totalBytes += value.byteLength;
    }
    if (totalBytes >= maxBytes) {
      await reader.cancel();
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder().decode(concatPrefixChunks(chunks, totalBytes, maxBytes));
}

async function readRedactedSnippet(
  response: Response,
  secrets: readonly string[],
): Promise<string> {
  try {
    let maxSecretLen = 0;
    for (const secret of secrets) {
      if (secret.length > maxSecretLen) maxSecretLen = secret.length;
    }
    // Read slightly past the snippet cap so secrets spanning byte 512 are redacted intact.
    const readCap = MAX_ERROR_SNIPPET_BYTES + Math.min(maxSecretLen, MAX_SECRET_OVERLAP_BYTES);
    const raw = await readBoundedPrefixText(response, readCap);
    return redactSecrets(raw, secrets).slice(0, MAX_ERROR_SNIPPET_BYTES);
  } catch {
    return "";
  }
}

function getDefaultFetch(): ProviderFetchFn {
  return (input, init) => fetch(input, init);
}

function mapFetchFailure(
  providerId: string,
  err: unknown,
  callerSignal: AbortSignal | undefined,
  didTimeout: boolean,
  timeoutMs: number,
  secrets: readonly string[],
): ProviderError {
  if (callerSignal?.aborted) {
    return new ProviderError({
      code: "aborted",
      providerId,
      retryable: false,
      message: "Request aborted by caller.",
      cause: err,
    });
  }
  if (didTimeout) {
    return new ProviderError({
      code: "timeout",
      providerId,
      retryable: true,
      message: `Provider request timed out after ${timeoutMs} ms.`,
      cause: err,
    });
  }
  if (err instanceof ProviderError) return err;
  const safeMsg = err instanceof Error ? redactSecrets(err.message, secrets) : "network";
  return new ProviderError({
    code: "network_error",
    providerId,
    retryable: true,
    message: `Provider network error: ${safeMsg}`,
    cause: err,
  });
}

function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new Error("aborted"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(signal.reason ?? new Error("aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Executes one hardened Web-standard `fetch` call with `redirect: "manual"`,
 * full-lifecycle timeout composition (covering BOTH headers AND body consumption),
 * bounded redacted error snippets, and explicit 3xx rejection (`REQ-SEC-03`).
 */
export async function performHardenedFetch<T>(
  params: {
    readonly providerId: string;
    readonly url: string;
    readonly init: RequestInit;
    readonly fetchFn: ProviderFetchFn | undefined;
    readonly callerSignal: AbortSignal | undefined;
    readonly timeoutMs: number;
    readonly secrets: readonly string[];
    readonly nowFn: (() => number) | undefined;
  },
  consumeBody: (response: Response) => Promise<T>,
): Promise<T> {
  const fetchFn = params.fetchFn ?? getDefaultFetch();
  const composed = composeAbortSignal(params.callerSignal, params.timeoutMs);
  let response: Response | undefined;
  try {
    response = await raceWithSignal(
      fetchFn(params.url, {
        ...params.init,
        redirect: "manual",
        signal: composed.signal,
      }),
      composed.signal,
    );

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new ProviderError({
        code: "http_error",
        providerId: params.providerId,
        retryable: false,
        statusCode: response.status,
        message: `Provider redirect (${response.status}) rejected.`,
      });
    }

    if (!response.ok) {
      const nowMs = (params.nowFn ?? Date.now)();
      const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"), nowMs);
      const snippet = await raceWithSignal(
        readRedactedSnippet(response, params.secrets),
        composed.signal,
      );
      throw buildHttpStatusError(params.providerId, response.status, retryAfterMs, snippet);
    }

    return await raceWithSignal(consumeBody(response), composed.signal);
  } catch (err) {
    if (composed.didTimeout() || params.callerSignal?.aborted) {
      void response?.body?.cancel().catch(() => {});
    }
    throw mapFetchFailure(
      params.providerId,
      err,
      params.callerSignal,
      composed.didTimeout(),
      params.timeoutMs,
      params.secrets,
    );
  } finally {
    composed.cleanup();
  }
}
