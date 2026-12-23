import { isRetryableHttpStatus, isSafeNonIdempotentHttpStatus, ProviderError } from "./errors";
import {
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_RETRY_MAX_DELAY_MS,
  MAX_RETRY_ATTEMPTS_CAP,
  type RetryPolicy,
} from "./types";

const IPV4_DOTTED_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const NUMERIC_OR_HEX_IP_RE = /^(?:0x[0-9a-f]+|\d+)$/i;
const OCTAL_OR_HEX_SEGMENT_RE = /^(?:0[0-7]+|0x[0-9a-f]+)$/i;
const FORBIDDEN_HOST_SUFFIXES = [".localhost", ".local", ".internal"] as const;

export interface ComposedAbortSignal {
  readonly signal: AbortSignal;
  readonly didTimeout: () => boolean;
  readonly cleanup: () => void;
}

export type RetryMode = "idempotent" | "submit_without_key";

export interface ExecuteWithRetryOptions {
  readonly retryPolicy: RetryPolicy;
  readonly retryMode?: RetryMode;
  readonly callerSignal?: AbortSignal;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly randomFn?: () => number;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isLiteralIpOrLocalHost(normalizedHost: string): boolean {
  if (normalizedHost.startsWith("[") || normalizedHost.includes(":")) return true;
  if (normalizedHost === "localhost") return true;
  if (FORBIDDEN_HOST_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix))) return true;
  if (IPV4_DOTTED_RE.test(normalizedHost)) return true;
  if (NUMERIC_OR_HEX_IP_RE.test(normalizedHost)) return true;
  const parts = normalizedHost.split(".");
  return parts.length > 0 && parts.every((part) => OCTAL_OR_HEX_SEGMENT_RE.test(part));
}

function parseHttpsUrl(rawUrl: string, providerId: string): URL {
  try {
    return new URL(rawUrl);
  } catch {
    throw new ProviderError({
      code: "invalid_url",
      providerId,
      retryable: false,
      message: "Provider URL is malformed.",
    });
  }
}

/**
 * Validates provider/output URLs strictly: HTTPS only, no credentials, no literal IPv4/IPv6,
 * no `localhost`/`.local`/`.internal`, trailing dot stripped before allowlist check.
 * Note: runtime DNS-rebinding enforcement lives in `T-026`'s egress proxy layer.
 */
export function validateProviderUrl(
  rawUrl: string,
  providerId: string,
  allowedHosts?: ReadonlySet<string>,
): URL {
  const url = parseHttpsUrl(rawUrl, providerId);
  if (url.protocol !== "https:") {
    throw new ProviderError({
      code: "invalid_url",
      providerId,
      retryable: false,
      message: "Provider URL must use https://.",
    });
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new ProviderError({
      code: "invalid_url",
      providerId,
      retryable: false,
      message: "Provider URL must not contain embedded credentials.",
    });
  }
  const normalizedHost = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (normalizedHost.length === 0 || isLiteralIpOrLocalHost(normalizedHost)) {
    throw new ProviderError({
      code: "invalid_url",
      providerId,
      retryable: false,
      message: "Provider URL host is forbidden.",
    });
  }
  if (allowedHosts !== undefined && !allowedHosts.has(normalizedHost)) {
    throw new ProviderError({
      code: "invalid_url",
      providerId,
      retryable: false,
      message: `Provider URL host "${normalizedHost}" is not in allowedHosts.`,
    });
  }
  return url;
}

/** Strips MIME parameters (e.g. `; charset=binary`) and lowercases the essence. */
export function normalizeContentType(rawHeader: string | null): string | null {
  if (rawHeader === null) return null;
  const essence = rawHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  return essence.length > 0 ? essence : null;
}

/** Parses `Retry-After` (seconds or HTTP-date) without clamping so callers can fail fast. */
export function parseRetryAfterMs(headerValue: string | null, nowMs: number): number | undefined {
  if (headerValue === null) return undefined;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1_000 : undefined;
  }
  const targetMs = Date.parse(trimmed);
  if (Number.isNaN(targetMs)) return undefined;
  return Math.max(0, targetMs - nowMs);
}

/** Combines an optional caller `AbortSignal` with a per-request timeout timer. */
export function composeAbortSignal(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): ComposedAbortSignal {
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = (): void => {
    controller.abort(callerSignal?.reason);
  };
  if (callerSignal?.aborted) {
    controller.abort(callerSignal.reason);
  } else {
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

function throwResponseTooLarge(providerId: string, maxBytes: number): never {
  throw new ProviderError({
    code: "response_too_large",
    providerId,
    retryable: false,
    message: `Provider response exceeded ${maxBytes} byte cap.`,
  });
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function checkContentLengthHeader(header: string | null, maxBytes: number): boolean {
  if (header === null) return false;
  const trimmed = header.trim();
  return /^\d+$/.test(trimmed) && Number(trimmed) > maxBytes;
}

/** Streams a response body while enforcing an exact byte cap regardless of `Content-Length`. */
export async function readBoundedBytes(
  response: Response,
  maxBytes: number,
  providerId: string,
): Promise<Uint8Array> {
  if (checkContentLengthHeader(response.headers.get("content-length"), maxBytes)) {
    await response.body?.cancel();
    throwResponseTooLarge(providerId, maxBytes);
  }
  const body = response.body;
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throwResponseTooLarge(providerId, maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return concatChunks(chunks, totalBytes);
}

/** Reads and JSON-parses a byte-capped response body (`<= maxBytes`). */
export async function readBoundedJson(
  response: Response,
  maxBytes: number,
  providerId: string,
): Promise<unknown> {
  const bytes = await readBoundedBytes(response, maxBytes, providerId);
  const text = new TextDecoder().decode(bytes);
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new ProviderError({
      code: "schema_validation_failed",
      providerId,
      retryable: false,
      message: "Provider returned invalid JSON body.",
      cause: err,
    });
  }
}

/** Classifies non-2xx HTTP status into a typed `ProviderError`. */
export function buildHttpStatusError(
  providerId: string,
  status: number,
  retryAfterMs: number | undefined,
  redactedSnippet: string,
): ProviderError {
  if (status === 401 || status === 403) {
    return new ProviderError({
      code: "auth_failed",
      providerId,
      retryable: false,
      statusCode: status,
      message: `Provider auth failed (${status}).`,
      details: redactedSnippet,
    });
  }
  if (status === 429) {
    return new ProviderError({
      code: "rate_limited",
      providerId,
      retryable: true,
      statusCode: 429,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      message: "Provider rate limit exceeded (429).",
      details: redactedSnippet,
    });
  }
  return new ProviderError({
    code: "http_error",
    providerId,
    retryable: isRetryableHttpStatus(status),
    statusCode: status,
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    message: `Provider HTTP error (${status}).`,
    details: redactedSnippet,
  });
}

function shouldRetryError(err: ProviderError, retryMode: RetryMode): boolean {
  if (!err.retryable) return false;
  if (retryMode === "idempotent") return true;
  if (err.code === "rate_limited") return true;
  return err.code === "http_error" && err.statusCode !== undefined
    ? isSafeNonIdempotentHttpStatus(err.statusCode)
    : false;
}

function computeDelayMs(
  err: ProviderError,
  attempt: number,
  policy: RetryPolicy,
  randomFn: () => number,
): number | null {
  if (err.retryAfterMs !== undefined) {
    if (err.retryAfterMs > policy.maxDelayMs) return null;
    return err.retryAfterMs;
  }
  const base = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** attempt);
  const jitter = Math.max(0, Math.min(1, randomFn()));
  return Math.round(base * (0.5 + 0.5 * jitter));
}

function normalizeRetryPolicy(policy: RetryPolicy): RetryPolicy {
  const safeMaxRetries = Number.isFinite(policy.maxRetries) ? Math.trunc(policy.maxRetries) : 0;
  const safeBase = Number.isFinite(policy.baseDelayMs)
    ? policy.baseDelayMs
    : DEFAULT_RETRY_BASE_DELAY_MS;
  const safeMax = Number.isFinite(policy.maxDelayMs)
    ? policy.maxDelayMs
    : DEFAULT_RETRY_MAX_DELAY_MS;
  return {
    maxRetries: Math.min(Math.max(0, safeMaxRetries), MAX_RETRY_ATTEMPTS_CAP),
    baseDelayMs: Math.max(0, safeBase),
    maxDelayMs: Math.max(0, safeMax),
  };
}

function resolveNextRetryDelay(
  providerId: string,
  err: unknown,
  attempt: number,
  maxAttempts: number,
  policy: RetryPolicy,
  retryMode: RetryMode,
  callerSignal: AbortSignal | undefined,
  randomFn: () => number,
): number {
  if (callerSignal?.aborted) {
    throw new ProviderError({
      code: "aborted",
      providerId,
      retryable: false,
      message: "Request aborted by caller.",
      cause: err,
    });
  }
  if (!(err instanceof ProviderError)) throw err;
  if (attempt + 1 >= maxAttempts || !shouldRetryError(err, retryMode)) throw err;
  const delayMs = computeDelayMs(err, attempt, policy, randomFn);
  if (delayMs === null) throw err;
  return delayMs;
}

/**
 * Power-of-10 bounded retry loop with jittered exponential backoff,
 * `Retry-After` fail-fast handling, and non-idempotent job-submit protection.
 */
export async function executeWithRetry<T>(
  providerId: string,
  operation: (attempt: number) => Promise<T>,
  options: ExecuteWithRetryOptions,
): Promise<T> {
  const policy = normalizeRetryPolicy(options.retryPolicy);
  const retryMode = options.retryMode ?? "idempotent";
  const sleepFn = options.sleepFn ?? defaultSleep;
  const randomFn = options.randomFn ?? Math.random;

  if (options.callerSignal?.aborted) {
    throw new ProviderError({
      code: "aborted",
      providerId,
      retryable: false,
      message: "Request aborted by caller before dispatch.",
    });
  }

  const maxAttempts = 1 + policy.maxRetries;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (err) {
      const delayMs = resolveNextRetryDelay(
        providerId,
        err,
        attempt,
        maxAttempts,
        policy,
        retryMode,
        options.callerSignal,
        randomFn,
      );
      if (delayMs > 0) await sleepFn(delayMs);
    }
  }
  throw new ProviderError({
    code: "http_error",
    providerId,
    retryable: false,
    message: "Retry loop exited unexpectedly.",
  });
}
