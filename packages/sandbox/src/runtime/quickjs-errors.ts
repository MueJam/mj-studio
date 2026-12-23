import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten-core";
import { SandboxError } from "./errors";
import { MAX_ERROR_MESSAGE_CHARS, MAX_OUTPUT_BYTES } from "./limits";

export interface FormattedVmError {
  readonly name: string;
  readonly message: string;
  readonly stack: string;
}

export const EMPTY_FORMATTED_ERROR: FormattedVmError = {
  name: "Error",
  message: "Uncaught exception",
  stack: "",
};

function parseFormattedError(text: string): FormattedVmError {
  try {
    const parsed = JSON.parse(text) as Partial<FormattedVmError>;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "Error",
      message: typeof parsed.message === "string" ? parsed.message : "Uncaught exception",
      stack: typeof parsed.stack === "string" ? parsed.stack : "",
    };
  } catch {
    return EMPTY_FORMATTED_ERROR;
  }
}

export function formatVmError(
  context: QuickJSContext,
  formatErrorHandle: QuickJSHandle,
  errorHandle: QuickJSHandle,
): FormattedVmError {
  const call = context.callFunction(formatErrorHandle, context.undefined, errorHandle);
  if (call.error !== undefined) {
    call.error.dispose();
    return EMPTY_FORMATTED_ERROR;
  }
  const resultHandle = call.value;
  try {
    if (context.typeof(resultHandle) !== "string") {
      return EMPTY_FORMATTED_ERROR;
    }
    const text = context.getString(resultHandle);
    if (text.length > MAX_ERROR_MESSAGE_CHARS + 4096) {
      return EMPTY_FORMATTED_ERROR;
    }
    return parseFormattedError(text);
  } finally {
    resultHandle.dispose();
  }
}

function extractLineColumn(text: string): { line?: number; column?: number } {
  const match = /script\.ts:(\d+):(\d+)/.exec(text);
  if (match === null) {
    return {};
  }
  const line = Number.parseInt(match[1] ?? "", 10);
  const column = Number.parseInt(match[2] ?? "", 10);
  if (!Number.isInteger(line) || !Number.isInteger(column) || line < 1 || column < 1) {
    return {};
  }
  return { line, column };
}

export function mapVmError(formatted: FormattedVmError): SandboxError {
  const joined = `${formatted.name}\n${formatted.message}`.toLowerCase();
  const position = extractLineColumn(`${formatted.stack}\n${formatted.message}`);
  if (joined.includes("maximum call stack") || joined.includes("stack overflow")) {
    return new SandboxError("stack_overflow", "Sandbox call stack limit exceeded.", position);
  }
  if (joined.includes("out of memory") || joined.includes("memory limit")) {
    return new SandboxError("memory_limit", "Sandbox memory limit exceeded.", position);
  }
  if (formatted.name.toLowerCase() === "syntaxerror") {
    return new SandboxError(
      "syntax_error",
      formatted.message.length > 0 ? formatted.message : "Sandbox syntax error.",
      position,
    );
  }
  return new SandboxError(
    "runtime_error",
    formatted.message.length > 0 ? formatted.message : "Sandbox runtime error.",
    position,
  );
}

export function mapEncodedError(formatted: FormattedVmError): SandboxError {
  const message = formatted.message;
  if (message.includes("__muejam_promise_result__")) {
    return new SandboxError(
      "invalid_result",
      "Sandbox scripts must return a DeltaBundle, not a Promise.",
    );
  }
  if (message.includes("__muejam_output_limit__")) {
    return new SandboxError(
      "limit_exceeded",
      `Sandbox result exceeds the ${MAX_OUTPUT_BYTES} byte limit.`,
    );
  }
  if (message.includes("__muejam_json_result__")) {
    return new SandboxError("invalid_result", "Sandbox result could not be serialized as JSON.");
  }
  return mapVmError(formatted);
}
