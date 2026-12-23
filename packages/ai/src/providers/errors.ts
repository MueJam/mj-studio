/** Closed error code taxonomy for stateless AI provider adapters (`REQ-INT-04`). */
export type ProviderErrorCode =
  | "invalid_request"
  | "invalid_url"
  | "quota_exceeded"
  | "tier_not_permitted"
  | "model_not_allowed"
  | "auth_failed"
  | "rate_limited"
  | "timeout"
  | "aborted"
  | "network_error"
  | "http_error"
  | "response_too_large"
  | "invalid_content_type"
  | "schema_validation_failed"
  | "job_failed"
  | "unsupported";

export interface ProviderErrorInit {
  readonly code: ProviderErrorCode;
  readonly providerId: string;
  readonly retryable: boolean;
  readonly message: string;
  readonly statusCode?: number;
  readonly retryAfterMs?: number;
  readonly details?: string;
  readonly cause?: unknown;
}

const BEARER_SECRET_RE = /\b(bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi;
const PREFIX_SECRET_RE =
  /(?:^|[^A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{6,}|ghp_[A-Za-z0-9]{6,}|eyJ[A-Za-z0-9._-]{8,}|AKIA[A-Z0-9]{8,})/g;
const QUERY_SECRET_RE = /([?&](?:api_?key|key|token|access_token|secret)=)[^&#\s]+/gi;

/**
 * Typed error raised at every AI provider trust boundary.
 * Messages are always passed through `redactSecrets()` before leaving the adapter.
 */
export class ProviderError extends Error {
  public readonly code: ProviderErrorCode;
  public readonly providerId: string;
  public readonly retryable: boolean;
  public readonly statusCode?: number;
  public readonly retryAfterMs?: number;
  public readonly details?: string;

  public constructor(init: ProviderErrorInit) {
    super(init.message, init.cause !== undefined ? { cause: init.cause } : undefined);
    this.name = "ProviderError";
    this.code = init.code;
    this.providerId = init.providerId;
    this.retryable = init.retryable;
    if (init.statusCode !== undefined) this.statusCode = init.statusCode;
    if (init.retryAfterMs !== undefined) this.retryAfterMs = init.retryAfterMs;
    if (init.details !== undefined) this.details = init.details;
  }
}

/** Strips bearer tokens, credential prefixes, query secrets, and exact secret strings. */
export function redactSecrets(text: string, extraSecrets?: readonly string[]): string {
  let out = text
    .replace(BEARER_SECRET_RE, "$1[REDACTED]")
    .replace(PREFIX_SECRET_RE, (match) => {
      const lead = match[0] ?? "";
      return /[A-Za-z0-9]/.test(lead) ? "[REDACTED]" : `${lead}[REDACTED]`;
    })
    .replace(QUERY_SECRET_RE, "$1[REDACTED]");

  if (extraSecrets !== undefined) {
    for (const secret of extraSecrets) {
      if (secret.length > 0) {
        out = out.replaceAll(secret, "[REDACTED]");
      }
    }
  }
  return out;
}

/** True for transient HTTP status codes safe to retry on idempotent requests. */
export function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

/**
 * True for HTTP statuses always safe to retry even on non-idempotent job submission
 * (`429` rate limit and `503` service unavailable imply the request was not accepted).
 */
export function isSafeNonIdempotentHttpStatus(status: number): boolean {
  return status === 429 || status === 503;
}
