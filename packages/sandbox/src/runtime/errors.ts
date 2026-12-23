import { MAX_ERROR_MESSAGE_CHARS } from "./limits";

export const SANDBOX_ERROR_CODES = [
  "type_syntax_error",
  "syntax_error",
  "runtime_error",
  "fuel_exhausted",
  "memory_limit",
  "stack_overflow",
  "invalid_request",
  "invalid_result",
  "invalid_state",
  "limit_exceeded",
  "internal_error",
] as const;

export type SandboxErrorCode = (typeof SANDBOX_ERROR_CODES)[number];

export interface SandboxErrorDetails {
  readonly line?: number;
  readonly column?: number;
  readonly cause?: unknown;
}

export interface SerializedSandboxError {
  readonly code: SandboxErrorCode;
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

/** Sanitizes an error message for wire/host exposure while preserving useful diagnostics. */
export function sanitizeSandboxErrorMessage(message: string): string {
  let scrubbed = "";
  for (let index = 0; index < message.length; index += 1) {
    const code = message.charCodeAt(index);
    const forbidden =
      code === 0 || (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;
    scrubbed += forbidden ? " " : message.charAt(index);
  }
  const normalized = scrubbed.replace(/\s+/g, " ").trim();
  if (normalized.length === 0) {
    return "Sandbox execution failed.";
  }
  return normalized.length > MAX_ERROR_MESSAGE_CHARS
    ? normalized.slice(0, MAX_ERROR_MESSAGE_CHARS)
    : normalized;
}

function normalizePosition(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isInteger(value) || value < 1) {
    return undefined;
  }
  return value;
}

/** Typed, sanitized sandbox failure surfaced across runtime, worker, and client boundaries. */
export class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  readonly line?: number;
  readonly column?: number;

  constructor(code: SandboxErrorCode, message: string, details: SandboxErrorDetails = {}) {
    super(sanitizeSandboxErrorMessage(message));
    this.name = "SandboxError";
    this.code = code;
    const line = normalizePosition(details.line);
    const column = normalizePosition(details.column);
    if (line !== undefined) {
      this.line = line;
    }
    if (column !== undefined) {
      this.column = column;
    }
    if (details.cause !== undefined) {
      (this as { cause?: unknown }).cause = details.cause;
    }
  }
}

export function isSandboxError(value: unknown): value is SandboxError {
  return value instanceof SandboxError;
}

export function serializeSandboxError(error: SandboxError): SerializedSandboxError {
  const wire: {
    code: SandboxErrorCode;
    message: string;
    line?: number;
    column?: number;
  } = {
    code: error.code,
    message: error.message,
  };
  if (error.line !== undefined) {
    wire.line = error.line;
  }
  if (error.column !== undefined) {
    wire.column = error.column;
  }
  return wire;
}

export function toSerializedSandboxError(error: unknown): SerializedSandboxError {
  if (error instanceof SandboxError) {
    return serializeSandboxError(error);
  }
  return {
    code: "internal_error",
    message: "Sandbox execution failed.",
  };
}

export function fromSerializedSandboxError(error: SerializedSandboxError): SandboxError {
  return new SandboxError(error.code, error.message, {
    line: error.line,
    column: error.column,
  });
}
