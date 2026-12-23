import { describe, expect, it } from "vitest";
import { SandboxError } from "../../src/runtime/errors";
import { buildSandboxReadSnapshot } from "../../src/runtime/host-snapshot";
import { KernelSliceSync } from "../../src/runtime/kernel-slice";
import { MAX_SOURCE_CHARS } from "../../src/runtime/limits";
import type {
  SandboxEngine,
  SandboxExecutionRequest,
  SandboxExecutionResult,
} from "../../src/runtime/quickjs-engine";
import { createSandboxWorkerController } from "../../src/runtime/sandbox-worker";
import { createSandboxWorkerClient } from "../../src/runtime/worker-client";
import {
  createFakePortPair,
  encodeFakeSnapshot,
  encodeFakeWal,
  type FakeKernelDisposeTracker,
  FakeKernelSlice,
  FakeKernelSliceFactory,
  makeHostFixture,
  makeKernelState,
  makeValidBundle,
  makeValidScript,
} from "./helpers";

const STUB_METRICS = {
  startupMs: 1,
  stripMs: 1,
  execMs: 1,
  memoryUsedBytes: 1024,
};

class StubEngine implements SandboxEngine {
  readonly calls: SandboxExecutionRequest[] = [];
  failWith: unknown;

  execute(request: SandboxExecutionRequest): SandboxExecutionResult {
    this.calls.push(request);
    if (this.failWith !== undefined) {
      throw this.failWith;
    }
    return {
      bundle: makeValidBundle(request.baseRev ?? 3, request.snapshot.mode, "worker-stub"),
      metrics: STUB_METRICS,
    };
  }

  warmup(): void {}
}

function setupKernel(tracker: FakeKernelDisposeTracker): KernelSliceSync {
  return new KernelSliceSync({
    initial: new FakeKernelSlice(makeKernelState({ rev: 3 }), tracker),
    factory: new FakeKernelSliceFactory(tracker),
  });
}

async function captureAsyncError(promise: Promise<unknown>): Promise<SandboxError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SandboxError);
    return error as SandboxError;
  }
  throw new Error("expected promise rejection");
}

function snapshot() {
  return buildSandboxReadSnapshot(makeHostFixture({ mode: "dry_run", revision: 3 }));
}

describe("sandbox worker controller + client protocol", () => {
  it("syncs snapshots/WAL, executes on disposable kernel forks, and disposes cleanly", async () => {
    const { client: clientPort, worker: workerPort } = createFakePortPair();
    const received: unknown[] = [];
    clientPort.addEventListener("message", (event) => {
      received.push(event.data);
    });
    const tracker: FakeKernelDisposeTracker = { disposedCount: 0 };
    const kernel = setupKernel(tracker);
    const engine = new StubEngine();
    const controller = createSandboxWorkerController(workerPort, { engine, kernel });
    const client = createSandboxWorkerClient(clientPort);

    expect(received[0]).toEqual({ type: "ready" });

    const beforeExecute = tracker.disposedCount;
    const first = await client.execute({ code: makeValidScript(), snapshot: snapshot() });
    expect(first.bundle.transactions[0]?.provenance.label).toBe("worker-stub");
    expect(first.metrics).toEqual(STUB_METRICS);
    expect(engine.calls[0]?.baseRev).toBe(3);
    expect(tracker.disposedCount).toBe(beforeExecute + 1);

    const nextState = makeKernelState({ rev: 4, hash: "d".repeat(64) });
    const walAck = await client.syncWalEnvelope(
      encodeFakeWal(makeKernelState({ rev: 3 }), nextState),
    );
    expect(walAck).toEqual({ snapshotRev: 4, docHashHex: "d".repeat(64) });
    expect(kernel.metadata.snapshotRev).toBe(4);

    const afterWal = await client.execute({ code: makeValidScript(), snapshot: snapshot() });
    expect(afterWal.bundle.baseRev).toBe(4);
    expect(engine.calls[1]?.baseRev).toBe(4);

    const snapshotState = makeKernelState({ rev: 9, hash: "e".repeat(64) });
    const snapAck = await client.syncSnapshot(encodeFakeSnapshot(snapshotState));
    expect(snapAck).toEqual({ snapshotRev: 9, docHashHex: "e".repeat(64) });
    const afterSnapshot = await client.execute({ code: makeValidScript(), snapshot: snapshot() });
    expect(afterSnapshot.bundle.baseRev).toBe(9);

    client.dispose();
    expect(() => kernel.metadata).toThrowError(SandboxError);
    controller.receiveMessage({
      type: "execute",
      requestId: "after-dispose",
      code: "1",
      snapshot: snapshot(),
    });
    const last = received[received.length - 1] as {
      type?: string;
      requestId?: string;
      error?: { code?: string };
    };
    expect(last.type).toBe("error");
    expect(last.requestId).toBe("after-dispose");
    expect(last.error?.code).toBe("invalid_state");
  });

  it("rejects malformed, invalid-snapshot, oversized-code, and unknown-error requests safely", async () => {
    const { client: clientPort, worker: workerPort } = createFakePortPair();
    const received: unknown[] = [];
    clientPort.addEventListener("message", (event) => {
      received.push(event.data);
    });
    const tracker: FakeKernelDisposeTracker = { disposedCount: 0 };
    const kernel = setupKernel(tracker);
    const engine = new StubEngine();
    createSandboxWorkerController(workerPort, { engine, kernel });
    const client = createSandboxWorkerClient(clientPort);

    workerPort.emit({ type: "execute", requestId: "malformed-1", code: 123, snapshot: snapshot() });
    const malformed = received[received.length - 1] as {
      type?: string;
      requestId?: string;
      error?: { code?: string };
    };
    expect(malformed.type).toBe("error");
    expect(malformed.requestId).toBe("malformed-1");
    expect(malformed.error?.code).toBe("invalid_request");

    workerPort.emit({
      type: "execute",
      requestId: "bad-snapshot",
      code: "1",
      snapshot: { mode: "dry_run" },
    });
    const badSnapshot = received[received.length - 1] as {
      type?: string;
      requestId?: string;
      error?: { code?: string };
    };
    expect(badSnapshot.type).toBe("error");
    expect(badSnapshot.requestId).toBe("bad-snapshot");
    expect(badSnapshot.error?.code).toBe("invalid_request");

    const oversizedError = await captureAsyncError(
      client.execute({ code: " ".repeat(MAX_SOURCE_CHARS + 1), snapshot: snapshot() }),
    );
    expect(oversizedError.code).toBe("limit_exceeded");

    engine.failWith = new Error("HOST_SECRET_PATH C:\\Users\\secret");
    const beforeFailure = tracker.disposedCount;
    const internalError = await captureAsyncError(
      client.execute({ code: makeValidScript(), snapshot: snapshot() }),
    );
    expect(internalError.code).toBe("internal_error");
    expect(internalError.message).toBe("Sandbox execution failed.");
    expect(internalError.message).not.toContain("HOST_SECRET_PATH");
    expect(tracker.disposedCount).toBe(beforeFailure + 1);

    const malformedWithoutId = received[received.length - 1] as { type?: string };
    expect(malformedWithoutId.type).toBe("error");
    client.dispose();
  });

  it("rejects response-kind mismatches and terminates the client port on disposal", async () => {
    const { client: clientPort, worker: workerPort } = createFakePortPair();
    let terminated = false;
    (clientPort as { terminate?: () => void }).terminate = () => {
      terminated = true;
    };
    const client = createSandboxWorkerClient(clientPort);
    const executePromise = client.execute({
      code: makeValidScript(),
      snapshot: snapshot(),
    });

    const requestIds: string[] = [];
    workerPort.addEventListener("message", (event) => {
      const request = event.data as { requestId?: string };
      if (request.requestId !== undefined) {
        requestIds.push(request.requestId);
      }
    });
    const executeRequestId = requestIds[0];
    if (executeRequestId === undefined) {
      throw new Error("expected execute request id");
    }
    workerPort.postMessage({
      type: "sync-ack",
      requestId: executeRequestId,
      snapshotRev: 3,
      docHashHex: "c".repeat(64),
    });
    await expect(executePromise).rejects.toMatchObject({ code: "invalid_result" });

    const syncPromise = client.syncSnapshot(new Uint8Array([1, 2, 3]));
    const syncRequestId = requestIds[1];
    if (syncRequestId === undefined) {
      throw new Error("expected sync request id");
    }
    workerPort.postMessage({
      type: "result",
      requestId: syncRequestId,
      bundle: makeValidBundle(3, "dry_run", "kind-mismatch"),
      metrics: STUB_METRICS,
    });
    await expect(syncPromise).rejects.toMatchObject({ code: "invalid_result" });

    client.dispose();
    expect(terminated).toBe(true);
  });

  it("correlates out-of-order responses, rejects wire errors, malformed responses, and pending disposals", async () => {
    const { client: clientPort, worker: workerPort } = createFakePortPair();
    const client = createSandboxWorkerClient(clientPort);
    const executeSnapshot = snapshot();

    const firstPromise = client.execute({
      code: makeValidScript({ label: "one" }),
      snapshot: executeSnapshot,
    });
    const secondPromise = client.execute({
      code: makeValidScript({ label: "two" }),
      snapshot: executeSnapshot,
    });

    const requests: Array<{ requestId: string; type: string }> = [];
    workerPort.addEventListener("message", (event) => {
      requests.push(event.data as { requestId: string; type: string });
    });
    expect(requests).toHaveLength(2);
    const firstRequest = requests[0];
    const secondRequest = requests[1];
    if (firstRequest === undefined || secondRequest === undefined) {
      throw new Error("expected two execute requests");
    }

    workerPort.postMessage({
      type: "result",
      requestId: secondRequest.requestId,
      bundle: makeValidBundle(3, "dry_run", "two"),
      metrics: STUB_METRICS,
    });
    workerPort.postMessage({
      type: "result",
      requestId: firstRequest.requestId,
      bundle: makeValidBundle(3, "dry_run", "one"),
      metrics: STUB_METRICS,
    });

    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);
    expect(firstResult.bundle.transactions[0]?.provenance.label).toBe("one");
    expect(secondResult.bundle.transactions[0]?.provenance.label).toBe("two");

    const thirdPromise = client.execute({ code: makeValidScript(), snapshot: executeSnapshot });
    const thirdRequest = requests[2];
    if (thirdRequest === undefined) {
      throw new Error("expected third execute request");
    }
    workerPort.postMessage({
      type: "error",
      requestId: thirdRequest.requestId,
      error: { code: "runtime_error", message: "wire boom", line: 4, column: 7 },
    });
    const wireError = await captureAsyncError(thirdPromise);
    expect(wireError.code).toBe("runtime_error");
    expect(wireError.message).toContain("wire boom");
    expect(wireError.line).toBe(4);
    expect(wireError.column).toBe(7);

    const fourthPromise = client.execute({ code: makeValidScript(), snapshot: executeSnapshot });
    const fourthRequest = requests[3];
    if (fourthRequest === undefined) {
      throw new Error("expected fourth execute request");
    }
    workerPort.postMessage({
      type: "result",
      requestId: fourthRequest.requestId,
      bundle: {},
      metrics: {},
    });
    const malformedError = await captureAsyncError(fourthPromise);
    expect(malformedError.code).toBe("invalid_result");

    const pendingPromise = client.execute({ code: makeValidScript(), snapshot: executeSnapshot });
    client.dispose();
    const disposedError = await captureAsyncError(pendingPromise);
    expect(disposedError.code).toBe("invalid_state");
  });
});
