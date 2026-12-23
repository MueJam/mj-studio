import { utf8ByteLength } from "@muejam/sdk";
import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten-core";
import { SandboxError } from "./errors";
import { MAX_OUTPUT_BYTES } from "./limits";
import { formatVmError, mapEncodedError } from "./quickjs-errors";

/**
 * Runs the VM-side bounded JSON serializer on the user's return value, then reads the string
 * handle only after the in-VM byte cap passed. Host-side cap re-check is defense in depth.
 */
export function encodeVmResult(
  context: QuickJSContext,
  encodeHandle: QuickJSHandle,
  valueHandle: QuickJSHandle,
  formatHandle: QuickJSHandle,
  isTimedOut: () => boolean,
  fuelLimitMs: number,
): string {
  const call = context.callFunction(encodeHandle, context.undefined, valueHandle);
  if (call.error !== undefined) {
    const errorHandle = call.error;
    try {
      if (isTimedOut()) {
        throw new SandboxError(
          "fuel_exhausted",
          `Sandbox execution exceeded ${fuelLimitMs} ms CPU fuel limit.`,
        );
      }
      const formatted = formatVmError(context, formatHandle, errorHandle);
      throw mapEncodedError(formatted);
    } finally {
      errorHandle.dispose();
    }
  }
  const encodedHandle = call.value;
  try {
    if (context.typeof(encodedHandle) !== "string") {
      throw new SandboxError("invalid_result", "Sandbox result serializer returned a non-string.");
    }
    const encoded = context.getString(encodedHandle);
    if (utf8ByteLength(encoded) > MAX_OUTPUT_BYTES) {
      throw new SandboxError(
        "limit_exceeded",
        `Sandbox result exceeds the ${MAX_OUTPUT_BYTES} byte limit.`,
      );
    }
    return encoded;
  } finally {
    encodedHandle.dispose();
  }
}
