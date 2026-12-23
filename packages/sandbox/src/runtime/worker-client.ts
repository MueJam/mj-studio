import type { DeltaBundle, ExecuteMode } from "@muejam/sdk";
import { fromSerializedSandboxError, SandboxError } from "./errors";
import type { SandboxMetrics } from "./quickjs-engine";
import { validateSandboxBundle } from "./result-validation";
import type { SandboxReadSnapshot } from "./snapshot-schema";
import {
  extractRequestId,
  type SandboxWorkerRequest,
  type SandboxWorkerResponse,
  sandboxWorkerResponseSchema,
} from "./worker-protocol";

export interface SandboxClientPort {
  postMessage(message: unknown): void;
  addEventListener(type: "message", handler: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", handler: (event: MessageEvent) => void): void;
  terminate?(): void;
}

export interface SandboxSyncAck {
  readonly snapshotRev: number;
  readonly docHashHex: string;
}

export interface SandboxClientExecutionResult {
  readonly bundle: DeltaBundle;
  readonly metrics: SandboxMetrics;
}

export interface SandboxWorkerClient {
  syncSnapshot(snapshotCbor: Uint8Array): Promise<SandboxSyncAck>;
  syncWalEnvelope(walEnvelopeCbor: Uint8Array): Promise<SandboxSyncAck>;
  execute(request: {
    readonly code: string;
    readonly snapshot: SandboxReadSnapshot;
  }): Promise<SandboxClientExecutionResult>;
  dispose(): void;
}

type ExpectedResponseKind = "sync" | "execute";

interface PendingEntry {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
  readonly expected: ExpectedResponseKind;
  readonly mode?: ExecuteMode;
}

interface ClientState {
  disposed: boolean;
  sequence: number;
}

function rejectMalformedResponse(raw: unknown, pending: Map<string, PendingEntry>): void {
  const requestId = extractRequestId(raw);
  const entry = pending.get(requestId);
  if (entry === undefined) {
    return;
  }
  pending.delete(requestId);
  entry.reject(new SandboxError("invalid_result", "Malformed sandbox worker response."));
}

function rejectKindMismatch(entry: PendingEntry): void {
  entry.reject(new SandboxError("invalid_result", "Sandbox worker response kind mismatch."));
}

function resolvePendingResponse(response: SandboxWorkerResponse, entry: PendingEntry): void {
  if (response.type === "error") {
    entry.reject(fromSerializedSandboxError(response.error));
    return;
  }
  if (response.type === "sync-ack") {
    if (entry.expected !== "sync") {
      rejectKindMismatch(entry);
      return;
    }
    entry.resolve({
      snapshotRev: response.snapshotRev,
      docHashHex: response.docHashHex,
    } satisfies SandboxSyncAck);
    return;
  }
  if (response.type !== "result") {
    return;
  }
  if (entry.expected !== "execute") {
    rejectKindMismatch(entry);
    return;
  }
  try {
    const bundle = validateSandboxBundle(response.bundle, { mode: entry.mode });
    entry.resolve({
      bundle,
      metrics: response.metrics,
    } satisfies SandboxClientExecutionResult);
  } catch (error) {
    entry.reject(error);
  }
}

function sendClientRequest<T>(
  port: SandboxClientPort,
  pending: Map<string, PendingEntry>,
  state: ClientState,
  expected: ExpectedResponseKind,
  mode: ExecuteMode | undefined,
  buildRequest: (requestId: string) => SandboxWorkerRequest,
): Promise<T> {
  if (state.disposed) {
    return Promise.reject(new SandboxError("invalid_state", "Sandbox worker client is disposed."));
  }
  state.sequence += 1;
  const requestId = `req-${state.sequence}`;
  return new Promise<T>((resolve, reject) => {
    pending.set(requestId, {
      resolve: (value) => resolve(value as T),
      reject,
      expected,
      mode,
    });
    try {
      port.postMessage(buildRequest(requestId));
    } catch (error) {
      pending.delete(requestId);
      reject(
        new SandboxError("invalid_state", "Failed to post sandbox worker request.", {
          cause: error,
        }),
      );
    }
  });
}

function handleClientMessage(pending: Map<string, PendingEntry>, event: MessageEvent): void {
  const parsed = sandboxWorkerResponseSchema.safeParse(event.data);
  if (!parsed.success) {
    rejectMalformedResponse(event.data, pending);
    return;
  }
  const response = parsed.data;
  if (response.type === "ready" || response.type === "disposed") {
    return;
  }
  const entry = pending.get(response.requestId);
  if (entry === undefined) {
    return;
  }
  pending.delete(response.requestId);
  resolvePendingResponse(response, entry);
}

function disposeClient(
  port: SandboxClientPort,
  pending: Map<string, PendingEntry>,
  state: ClientState,
  listener: (event: MessageEvent) => void,
): void {
  if (state.disposed) {
    return;
  }
  state.disposed = true;
  try {
    port.postMessage({ type: "dispose" } satisfies SandboxWorkerRequest);
  } catch {
    // Port is already closed.
  }
  port.removeEventListener("message", listener);
  for (const entry of pending.values()) {
    entry.reject(new SandboxError("invalid_state", "Sandbox worker client disposed."));
  }
  pending.clear();
  port.terminate?.();
}

/** Thin request/response client for a sandbox DedicatedWorker (or in-process test port). */
export function createSandboxWorkerClient(port: SandboxClientPort): SandboxWorkerClient {
  const pending = new Map<string, PendingEntry>();
  const state: ClientState = { disposed: false, sequence: 0 };
  const onMessage = (event: MessageEvent): void => {
    handleClientMessage(pending, event);
  };
  port.addEventListener("message", onMessage);
  return {
    syncSnapshot: (snapshotCbor) =>
      sendClientRequest<SandboxSyncAck>(port, pending, state, "sync", undefined, (requestId) => ({
        type: "sync-snapshot",
        requestId,
        snapshotCbor,
      })),
    syncWalEnvelope: (walEnvelopeCbor) =>
      sendClientRequest<SandboxSyncAck>(port, pending, state, "sync", undefined, (requestId) => ({
        type: "sync-wal",
        requestId,
        walEnvelopeCbor,
      })),
    execute: (request) =>
      sendClientRequest<SandboxClientExecutionResult>(
        port,
        pending,
        state,
        "execute",
        request.snapshot.mode,
        (requestId) => ({
          type: "execute",
          requestId,
          code: request.code,
          snapshot: request.snapshot,
        }),
      ),
    dispose: () => disposeClient(port, pending, state, onMessage),
  };
}
