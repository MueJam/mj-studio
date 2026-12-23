export const FIREWALL_ERROR_CODES = [
  "invalid_request",
  "invalid_policy",
  "invalid_bundle",
  "invalid_authorization",
  "internal_error",
] as const;

export type FirewallErrorCode = (typeof FIREWALL_ERROR_CODES)[number];

const MAX_ERROR_MESSAGE_CHARS = 512;

function sanitizeMessage(message: string): string {
  let scrubbed = "";
  for (let index = 0; index < message.length; index += 1) {
    const code = message.charCodeAt(index);
    const forbidden =
      code === 0 || (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;
    scrubbed += forbidden ? " " : message.charAt(index);
  }
  const normalized = scrubbed.replace(/\s+/g, " ").trim();
  if (normalized.length === 0) {
    return "Code Mode firewall error.";
  }
  return normalized.length > MAX_ERROR_MESSAGE_CHARS
    ? normalized.slice(0, MAX_ERROR_MESSAGE_CHARS)
    : normalized;
}

export interface FirewallErrorOptions {
  readonly cause?: unknown;
}

/** Typed, sanitized host-side Code Mode firewall failure. */
export class FirewallError extends Error {
  readonly code: FirewallErrorCode;

  constructor(code: FirewallErrorCode, message: string, options: FirewallErrorOptions = {}) {
    super(sanitizeMessage(message));
    this.name = "FirewallError";
    this.code = code;
    if (options.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

export function isFirewallError(value: unknown): value is FirewallError {
  return value instanceof FirewallError;
}
