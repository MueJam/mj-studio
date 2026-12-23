import { describe, expect, it } from "vitest";
import { ASR_SAMPLE_RATE_HZ, type IParakeetBackend } from "../../src/asr/index";
import { createTestHarness, MANIFEST } from "./worker-harness";

function sleepMs(durationMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

const TRANSCRIBE_BASE = {
  jobId: "job-teardown-order",
  assetSha256: "d".repeat(64),
  sourceRateHz: ASR_SAMPLE_RATE_HZ,
  totalSamples: ASR_SAMPLE_RATE_HZ,
  windowSec: 3,
  overlapSec: 1,
} as const;

describe("AsrWorkerClient & AsrWorkerHost teardown ordering", () => {
  it("cancels loadModel invoked immediately before teardownNow on a fresh worker", async () => {
    const { client, getStats, getDeviceRequestCount, getWorker, gpuLifecycle } = createTestHarness({
      idleTeardownMs: 1_500,
    });
    const loadPromise = client.loadModel(MANIFEST);
    const loadAssertion = expect(loadPromise).rejects.toMatchObject({ code: "ASR_ABORTED" });
    const metrics = await client.teardownNow();
    expect(metrics).toMatchObject({ destroyed: false, retainedBufferCount: 0 });
    await loadAssertion;
    await sleepMs(10);
    expect(getWorker()).toBeNull();
    expect(getDeviceRequestCount()).toBe(0);
    expect(gpuLifecycle.retainedBufferCount).toBe(0);
    expect(getStats()).toEqual({ gpuDestroyed: 0, bufDestroyed: 0, terminated: 0 });
  });

  it("cancels a same-tick replacement loadModel and never spawns a second GPU device", async () => {
    const { client, getStats, getDeviceRequestCount, gpuLifecycle } = createTestHarness({
      idleTeardownMs: 1_500,
    });
    await client.loadModel(MANIFEST);
    const secondLoad = client.loadModel(MANIFEST);
    const loadAssertion = expect(secondLoad).rejects.toMatchObject({ code: "ASR_ABORTED" });
    const metrics = await client.teardownNow();
    expect(metrics).toMatchObject({ destroyed: true, retainedBufferCount: 0 });
    await loadAssertion;
    await sleepMs(10);
    expect(getDeviceRequestCount()).toBe(1);
    expect(gpuLifecycle.retainedBufferCount).toBe(0);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 1, terminated: 1 });
  });

  it("cancels a transcribe invoked immediately before teardownNow without dispatching it", async () => {
    let releaseDispose!: () => void;
    const disposeGate = new Promise<void>((resolve) => {
      releaseDispose = resolve;
    });
    let markDisposeStarted!: () => void;
    const disposeStarted = new Promise<void>((resolve) => {
      markDisposeStarted = resolve;
    });
    let transcribeCalls = 0;
    const slowDisposeBackend: IParakeetBackend = {
      async load({ trackBuffer }) {
        trackBuffer({ destroy() {} });
      },
      async transcribeWindow() {
        transcribeCalls += 1;
        return { words: [] };
      },
      async dispose() {
        markDisposeStarted();
        await disposeGate;
      },
    };
    const { client, getStats } = createTestHarness({
      backend: slowDisposeBackend,
      idleTeardownMs: 1_500,
    });
    await client.loadModel(MANIFEST);
    const job = client.transcribe({ ...TRANSCRIBE_BASE });
    const jobAssertion = expect(job).rejects.toMatchObject({ code: "ASR_ABORTED" });
    const teardownPromise = client.teardownNow();
    await disposeStarted;
    releaseDispose();
    const metrics = await teardownPromise;
    expect(metrics).toMatchObject({ destroyed: true, retainedBufferCount: 0 });
    await jobAssertion;
    expect(transcribeCalls).toBe(0);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 0, terminated: 1 });
  });

  it("rejects direct host load/transcribe messages that arrive during teardown", async () => {
    let releaseDispose!: () => void;
    const disposeGate = new Promise<void>((resolve) => {
      releaseDispose = resolve;
    });
    let markDisposeStarted!: () => void;
    const disposeStarted = new Promise<void>((resolve) => {
      markDisposeStarted = resolve;
    });
    let loadCalls = 0;
    let transcribeCalls = 0;
    const slowDisposeBackend: IParakeetBackend = {
      async load({ trackBuffer }) {
        loadCalls += 1;
        trackBuffer({ destroy() {} });
      },
      async transcribeWindow() {
        transcribeCalls += 1;
        return { words: [] };
      },
      async dispose() {
        markDisposeStarted();
        await disposeGate;
      },
    };
    const { client, getHost, getDeviceRequestCount, gpuLifecycle, getStats } = createTestHarness({
      backend: slowDisposeBackend,
      idleTeardownMs: 1_500,
    });
    await client.loadModel(MANIFEST);
    const teardownPromise = client.teardownNow();
    await disposeStarted;
    const host = getHost();
    void host.handleMessage({
      type: "load_model",
      requestId: "manual-load-during-teardown",
      manifest: MANIFEST,
    });
    void host.handleMessage({
      type: "transcribe",
      requestId: "manual-tx-during-teardown",
      ...TRANSCRIBE_BASE,
    });
    await sleepMs(5);
    releaseDispose();
    const metrics = await teardownPromise;
    await sleepMs(10);
    expect(metrics).toMatchObject({ destroyed: true, retainedBufferCount: 0 });
    expect(loadCalls).toBe(1);
    expect(transcribeCalls).toBe(0);
    expect(getDeviceRequestCount()).toBe(1);
    expect(gpuLifecycle.retainedBufferCount).toBe(0);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 0, terminated: 1 });
  });

  it("bounds a hung previous-backend dispose before loading a replacement model", async () => {
    const order: string[] = [];
    const hangingDisposeBackend: IParakeetBackend = {
      async load({ trackBuffer }) {
        order.push("load");
        trackBuffer({ destroy() {} });
      },
      async transcribeWindow() {
        return { words: [] };
      },
      dispose() {
        order.push("dispose");
        return new Promise<void>(() => {});
      },
    };
    const { client, getStats } = createTestHarness({
      backend: hangingDisposeBackend,
      idleTeardownMs: 1_500,
    });
    await client.loadModel(MANIFEST);
    const startMs = performance.now();
    await client.loadModel(MANIFEST);
    expect(performance.now() - startMs).toBeLessThan(1_000);
    expect(order).toEqual(["load", "dispose", "load"]);
    const metrics = await client.teardownNow();
    expect(metrics).toMatchObject({ destroyed: true, retainedBufferCount: 0 });
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 0, terminated: 1 });
  });
});
