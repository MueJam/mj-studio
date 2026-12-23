import type { AsrWorkerHost } from "./asr-worker-host";

/** Minimal `DedicatedWorkerGlobalScope` surface needed by the Worker 7 shim. */
export interface AsrWorkerGlobalScopePort {
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  postMessage(message: unknown): void;
}

/**
 * Bind an `AsrWorkerHost` instance to a dedicated Worker 7 global scope.
 * Intentionally does NOT await each message serially so `cancel` and `teardown`
 * dispatch out-of-band while a transcription job is running.
 */
export function attachAsrWorkerScope(
  host: AsrWorkerHost,
  scope: AsrWorkerGlobalScopePort = self as unknown as AsrWorkerGlobalScopePort,
): void {
  scope.onmessage = (event) => {
    void host.handleMessage(event.data);
  };
}
