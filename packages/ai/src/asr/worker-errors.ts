import { AsrError } from "./types";

/** Convert any thrown value into a bounded, schema-valid Worker 7 error payload. */
export function toAsrErrorPayload(err: unknown): {
  readonly code: AsrError["code"];
  readonly message: string;
} {
  if (err instanceof AsrError) {
    return { code: err.code, message: err.message.slice(0, 1024) || err.code };
  }
  const msg = err instanceof Error ? err.message : String(err);
  return { code: "WORKER_CRASHED", message: msg.length > 0 ? msg.slice(0, 1024) : "Unknown error" };
}

/** Safely echo a bounded requestId from an invalid Worker 7 message, or `"unknown"`. */
export function extractRequestId(rawMessage: unknown): string {
  if (
    typeof rawMessage === "object" &&
    rawMessage !== null &&
    "requestId" in rawMessage &&
    typeof rawMessage.requestId === "string" &&
    rawMessage.requestId.length > 0 &&
    rawMessage.requestId.length <= 128
  ) {
    return rawMessage.requestId;
  }
  return "unknown";
}

/** Throw `ASR_ABORTED` when an in-flight operation's signal has been aborted. */
export function assertNotAborted(signal: AbortSignal, message: string): void {
  if (signal.aborted) {
    throw new AsrError("ASR_ABORTED", message);
  }
}
