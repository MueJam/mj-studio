import { validateDeltaBundle } from "@muejam/sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { buildSandboxReadSnapshot } from "../../src/runtime/host-snapshot";
import { KernelSliceSync } from "../../src/runtime/kernel-slice";
import { createSandboxEngine, type SandboxEngine } from "../../src/runtime/quickjs-engine";
import {
  createDefaultSandboxWorkerController,
  createSandboxWorkerController,
} from "../../src/runtime/sandbox-worker";
import { createSandboxWorkerClient } from "../../src/runtime/worker-client";
import {
  createFakePortPair,
  encodeFakeSnapshot,
  encodeFakeWal,
  FakeKernelSlice,
  FakeKernelSliceFactory,
  makeHostFixture,
  makeKernelState,
  makeValidScript,
} from "./helpers";

let engine: SandboxEngine;

beforeAll(async () => {
  engine = await createSandboxEngine();
  engine.warmup();
}, 30_000);

describe("sandbox worker + real QuickJS + WAL-synced kernel slice", () => {
  it("executes against the current WAL-synced kernel revision on each disposable fork", async () => {
    const tracker = { disposedCount: 0 };
    const initial = makeKernelState({ rev: 3, hash: "c".repeat(64) });
    const kernel = new KernelSliceSync({
      initial: new FakeKernelSlice(initial, tracker),
      factory: new FakeKernelSliceFactory(tracker),
    });
    const { client: clientPort, worker: workerPort } = createFakePortPair();
    const controller = createSandboxWorkerController(workerPort, { engine, kernel });
    const client = createSandboxWorkerClient(clientPort);

    const snapshotRev3 = buildSandboxReadSnapshot(
      makeHostFixture({ mode: "dry_run", revision: 3, withSecrets: true }),
    );
    const first = await client.execute({
      code: makeValidScript({ label: "wal-rev-3" }),
      snapshot: snapshotRev3,
    });
    expect(validateDeltaBundle(first.bundle)).toEqual({ ok: true });
    expect(first.bundle.baseRev).toBe(3);
    expect(first.metrics.startupMs).toBeGreaterThan(0);
    expect(tracker.disposedCount).toBe(1);

    const next = makeKernelState({ rev: 4, hash: "d".repeat(64) });
    const ack = await client.syncWalEnvelope(encodeFakeWal(initial, next));
    expect(ack.snapshotRev).toBe(4);

    const snapshotRev4 = buildSandboxReadSnapshot(
      makeHostFixture({ mode: "dry_run", revision: 4, withSecrets: true }),
    );
    const second = await client.execute({
      code: makeValidScript({ label: "wal-rev-4" }),
      snapshot: snapshotRev4,
    });
    expect(second.bundle.baseRev).toBe(4);
    expect(second.bundle.transactions[0]?.provenance.label).toBe("wal-rev-4");
    expect(validateDeltaBundle(second.bundle)).toEqual({ ok: true });

    client.dispose();
    controller.dispose();
  });

  it("queues early default-worker messages during warmup and fails queued calls on init errors", async () => {
    const { client: clientPort, worker: workerPort } = createFakePortPair();
    const initPromise = createDefaultSandboxWorkerController(workerPort, {
      kernelFactory: new FakeKernelSliceFactory(),
    });
    const client = createSandboxWorkerClient(clientPort);
    const snapshotRev3 = buildSandboxReadSnapshot(
      makeHostFixture({ mode: "dry_run", revision: 3, withSecrets: true }),
    );
    const snapshotPromise = client.syncSnapshot(encodeFakeSnapshot(makeKernelState({ rev: 3 })));
    const executePromise = client.execute({
      code: makeValidScript({ label: "default-bootstrap" }),
      snapshot: snapshotRev3,
    });
    const controller = await initPromise;
    expect((await snapshotPromise).snapshotRev).toBe(3);
    const result = await executePromise;
    expect(result.bundle.transactions[0]?.provenance.label).toBe("default-bootstrap");
    client.dispose();
    controller.dispose();

    const failingPair = createFakePortPair();
    const failingInit = createDefaultSandboxWorkerController(failingPair.worker, {
      kernelFactory: new FakeKernelSliceFactory(),
      engineOptions: {
        loadModule: () => Promise.reject(new Error("module load boom")),
      },
    });
    const failingClient = createSandboxWorkerClient(failingPair.client);
    const queuedRequest = failingClient.syncSnapshot(new Uint8Array([1]));
    await expect(failingInit).rejects.toThrow("module load boom");
    await expect(queuedRequest).rejects.toMatchObject({ code: "internal_error" });
    failingClient.dispose();
  }, 30_000);
});
