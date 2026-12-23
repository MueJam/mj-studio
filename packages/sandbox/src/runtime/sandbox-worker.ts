import { SandboxError, toSerializedSandboxError } from "./errors";
import {
  type IKernelSlice,
  type KernelSliceFactory,
  type KernelSliceMetadata,
  KernelSliceSync,
} from "./kernel-slice";
import { MAX_SOURCE_CHARS } from "./limits";
import {
  createSandboxEngine,
  type SandboxEngine,
  type SandboxEngineOptions,
} from "./quickjs-engine";
import {
  extractRequestId,
  type SandboxExecuteRequest,
  type SandboxWorkerRequest,
  type SandboxWorkerResponse,
  sandboxWorkerRequestSchema,
} from "./worker-protocol";

export interface SandboxWorkerHost {
  postMessage(message: unknown): void;
  addEventListener(type: "message", handler: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", handler: (event: MessageEvent) => void): void;
}

export interface SandboxWorkerControllerDeps {
  readonly engine: SandboxEngine;
  readonly kernel: KernelSliceSync;
}

export interface SandboxWorkerController {
  dispose(): void;
  receiveMessage(raw: unknown): void;
}

export interface SandboxWorkerBootstrapDeps {
  readonly kernelFactory: KernelSliceFactory;
  readonly initialSlice?: IKernelSlice;
  readonly engineOptions?: SandboxEngineOptions;
}

interface ControllerState {
  disposed: boolean;
  listener: ((event: MessageEvent) => void) | undefined;
}

type ActionableRequest = Exclude<SandboxWorkerRequest, { type: "dispose" }>;

function postToPort(port: SandboxWorkerHost, message: SandboxWorkerResponse): void {
  try {
    port.postMessage(message);
  } catch {
    // Port already closed; nothing useful to deliver.
  }
}

function postError(port: SandboxWorkerHost, requestId: string, error: unknown): void {
  postToPort(port, {
    type: "error",
    requestId,
    error: toSerializedSandboxError(error),
  });
}

function postSyncAck(
  port: SandboxWorkerHost,
  requestId: string,
  metadata: KernelSliceMetadata,
): void {
  postToPort(port, {
    type: "sync-ack",
    requestId,
    snapshotRev: metadata.snapshotRev,
    docHashHex: metadata.docHashHex,
  });
}

function executeKernelRequest(
  port: SandboxWorkerHost,
  deps: SandboxWorkerControllerDeps,
  request: SandboxExecuteRequest,
): void {
  if (request.code.length > MAX_SOURCE_CHARS) {
    throw new SandboxError(
      "limit_exceeded",
      `Sandbox source exceeds the ${MAX_SOURCE_CHARS} character limit.`,
    );
  }
  const fork = deps.kernel.fork();
  try {
    const result = deps.engine.execute({
      code: request.code,
      snapshot: request.snapshot,
      baseRev: fork.metadata.snapshotRev,
    });
    postToPort(port, {
      type: "result",
      requestId: request.requestId,
      bundle: result.bundle,
      metrics: result.metrics,
    });
  } finally {
    try {
      fork.slice.dispose?.();
    } catch {
      // Fork cleanup is best-effort; canonical slice is untouched.
    }
  }
}

function handleActionableRequest(
  port: SandboxWorkerHost,
  deps: SandboxWorkerControllerDeps,
  request: ActionableRequest,
): void {
  try {
    if (request.type === "sync-snapshot") {
      postSyncAck(port, request.requestId, deps.kernel.syncSnapshotCbor(request.snapshotCbor));
      return;
    }
    if (request.type === "sync-wal") {
      postSyncAck(
        port,
        request.requestId,
        deps.kernel.syncWalEnvelopeCbor(request.walEnvelopeCbor),
      );
      return;
    }
    executeKernelRequest(port, deps, request);
  } catch (error) {
    postError(port, request.requestId, error);
  }
}

function disposeController(
  port: SandboxWorkerHost,
  deps: SandboxWorkerControllerDeps,
  state: ControllerState,
): void {
  if (state.disposed) {
    return;
  }
  state.disposed = true;
  if (state.listener !== undefined) {
    port.removeEventListener("message", state.listener);
  }
  deps.kernel.dispose();
}

function handleIncomingMessage(
  port: SandboxWorkerHost,
  deps: SandboxWorkerControllerDeps,
  state: ControllerState,
  raw: unknown,
): void {
  if (state.disposed) {
    postError(
      port,
      extractRequestId(raw),
      new SandboxError("invalid_state", "Sandbox worker is disposed."),
    );
    return;
  }
  const parsed = sandboxWorkerRequestSchema.safeParse(raw);
  if (!parsed.success) {
    postError(
      port,
      extractRequestId(raw),
      new SandboxError("invalid_request", "Malformed sandbox worker request."),
    );
    return;
  }
  if (parsed.data.type === "dispose") {
    disposeController(port, deps, state);
    postToPort(port, { type: "disposed" });
    return;
  }
  handleActionableRequest(port, deps, parsed.data);
}

/**
 * Controller core shared by a real DedicatedWorker global and in-process test ports.
 * Processes one request at a time synchronously; each execution gets a disposable kernel fork.
 */
export function createSandboxWorkerController(
  port: SandboxWorkerHost,
  deps: SandboxWorkerControllerDeps,
): SandboxWorkerController {
  const state: ControllerState = { disposed: false, listener: undefined };
  const listener = (event: MessageEvent): void => {
    handleIncomingMessage(port, deps, state, event.data);
  };
  state.listener = listener;
  port.addEventListener("message", listener);
  postToPort(port, { type: "ready" });
  return {
    dispose: () => disposeController(port, deps, state),
    receiveMessage: (raw) => handleIncomingMessage(port, deps, state, raw),
  };
}

/**
 * Default worker bootstrap: queues early messages while QuickJS loads, warms the engine and
 * stripped SDK cache once, then hands ownership to the controller.
 */
export async function createDefaultSandboxWorkerController(
  port: SandboxWorkerHost,
  deps: SandboxWorkerBootstrapDeps,
): Promise<SandboxWorkerController> {
  const backlog: MessageEvent[] = [];
  const queueListener = (event: MessageEvent): void => {
    backlog.push(event);
  };
  port.addEventListener("message", queueListener);
  try {
    const engine = await createSandboxEngine(deps.engineOptions);
    engine.warmup();
    const kernel = new KernelSliceSync({
      initial: deps.initialSlice,
      factory: deps.kernelFactory,
    });
    port.removeEventListener("message", queueListener);
    const controller = createSandboxWorkerController(port, { engine, kernel });
    for (const event of backlog) {
      controller.receiveMessage(event.data);
    }
    return controller;
  } catch (error) {
    port.removeEventListener("message", queueListener);
    const failure = new SandboxError("internal_error", "Sandbox worker initialization failed.", {
      cause: error,
    });
    if (backlog.length === 0) {
      postError(port, "unknown", failure);
    }
    for (const event of backlog) {
      postError(port, extractRequestId(event.data), failure);
    }
    throw error;
  }
}
