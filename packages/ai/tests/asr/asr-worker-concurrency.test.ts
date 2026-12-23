import { describe, expect, it } from "vitest";
import {
  ASR_SAMPLE_RATE_HZ,
  ASR_TEARDOWN_DEADLINE_MS,
  AsrTranscriptDocumentSchema,
  type IAsrGpuBufferPort,
  type IParakeetBackend,
} from "../../src/asr/index";
import { createTestHarness, MANIFEST } from "./worker-harness";

function sleepMs(durationMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

const TRANSCRIBE_BASE = {
  jobId: "job-concurrency",
  assetSha256: "c".repeat(64),
  sourceRateHz: ASR_SAMPLE_RATE_HZ,
  totalSamples: ASR_SAMPLE_RATE_HZ,
  windowSec: 3,
  overlapSec: 1,
} as const;

describe("AsrWorkerClient & AsrWorkerHost concurrency and bounded teardown", () => {
  it("serializes concurrent loadModel calls: one succeeds, the other gets ASR_BUSY, one GPUDevice", async () => {
    const { client, getStats, getDeviceRequestCount } = createTestHarness({
      idleTeardownMs: 1_500,
    });
    const results = await Promise.allSettled([
      client.loadModel(MANIFEST),
      client.loadModel(MANIFEST),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason = rejected[0]?.status === "rejected" ? rejected[0].reason : null;
    expect(reason).toMatchObject({ code: "ASR_BUSY" });
    expect(getDeviceRequestCount()).toBe(1);

    const metrics = await client.teardownNow();
    expect(metrics).toMatchObject({ destroyed: true, retainedBufferCount: 0 });
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 1, terminated: 1 });
  });

  it("aborts an in-flight load on teardown and destroys any buffer registered late", async () => {
    let releaseLoad!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseLoad = resolve;
    });
    let markLoadEntered!: () => void;
    const loadEntered = new Promise<void>((resolve) => {
      markLoadEntered = resolve;
    });
    let lateBufferDestroyed = 0;
    const slowLoadBackend: IParakeetBackend = {
      async load({ trackBuffer }) {
        markLoadEntered();
        await gate;
        const buffer: IAsrGpuBufferPort = {
          destroy() {
            lateBufferDestroyed += 1;
          },
        };
        trackBuffer(buffer);
      },
      async transcribeWindow() {
        return { words: [] };
      },
      dispose() {},
    };
    const { client, getStats, gpuLifecycle } = createTestHarness({
      backend: slowLoadBackend,
      idleTeardownMs: 1_500,
    });
    const loadPromise = client.loadModel(MANIFEST);
    const loadAssertion = expect(loadPromise).rejects.toMatchObject({ code: "ASR_ABORTED" });
    await loadEntered;
    await expect(client.transcribe({ ...TRANSCRIBE_BASE })).rejects.toMatchObject({
      code: "ASR_BUSY",
    });

    const metrics = await client.teardownNow();
    expect(metrics).toMatchObject({ destroyed: true, retainedBufferCount: 0 });
    await loadAssertion;
    releaseLoad();
    await sleepMs(10);
    expect(lateBufferDestroyed).toBe(1);
    expect(gpuLifecycle.retainedBufferCount).toBe(0);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 0, terminated: 1 });
  });

  it("still destroys buffers and device within 2s when backend.dispose() hangs", async () => {
    const hangingDisposeBackend: IParakeetBackend = {
      async load({ trackBuffer }) {
        trackBuffer({ destroy() {} });
      },
      async transcribeWindow() {
        return { words: [] };
      },
      dispose() {
        return new Promise<void>(() => {});
      },
    };
    const { client, getStats } = createTestHarness({
      backend: hangingDisposeBackend,
      idleTeardownMs: 1_500,
    });
    await client.loadModel(MANIFEST);
    const startMs = performance.now();
    const metrics = await client.teardownNow();
    expect(metrics).toMatchObject({
      destroyed: true,
      destroyedBufferCount: 1,
      retainedBufferCount: 0,
    });
    expect(performance.now() - startMs).toBeLessThan(ASR_TEARDOWN_DEADLINE_MS);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 0, terminated: 1 });
  });

  it("still destroys buffers and device within 2s when a job ignores AbortSignal", async () => {
    let releaseJob!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseJob = resolve;
    });
    let markJobEntered!: () => void;
    const jobEntered = new Promise<void>((resolve) => {
      markJobEntered = resolve;
    });
    const hungJobBackend: IParakeetBackend = {
      async load({ trackBuffer }) {
        trackBuffer({ destroy() {} });
      },
      async transcribeWindow() {
        markJobEntered();
        await gate;
        return { words: [] };
      },
      dispose() {},
    };
    const { client, getStats } = createTestHarness({
      backend: hungJobBackend,
      idleTeardownMs: 1_500,
    });
    await client.loadModel(MANIFEST);
    const jobPromise = client.transcribe({ ...TRANSCRIBE_BASE });
    const jobAssertion = expect(jobPromise).rejects.toMatchObject({ code: "ASR_ABORTED" });
    await jobEntered;
    const startMs = performance.now();
    const metrics = await client.teardownNow();
    expect(metrics).toMatchObject({
      destroyed: true,
      destroyedBufferCount: 1,
      retainedBufferCount: 0,
    });
    expect(performance.now() - startMs).toBeLessThan(ASR_TEARDOWN_DEADLINE_MS);
    await jobAssertion;
    releaseJob();
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 0, terminated: 1 });
  });

  it("disposes the previous backend before loading a replacement model", async () => {
    const order: string[] = [];
    const reloadBackend: IParakeetBackend = {
      async load({ trackBuffer }) {
        order.push("load");
        trackBuffer({ destroy() {} });
      },
      async transcribeWindow() {
        return { words: [] };
      },
      dispose() {
        order.push("dispose");
      },
    };
    const { client } = createTestHarness({ backend: reloadBackend, idleTeardownMs: 1_500 });
    await client.loadModel(MANIFEST);
    await client.loadModel(MANIFEST);
    await client.teardownNow();
    expect(order).toEqual(["load", "dispose", "load", "dispose"]);
  });

  it("sanitizes oversized speakerId so host output always validates on the client", async () => {
    const longSpeakerBackend: IParakeetBackend = {
      async load() {},
      async transcribeWindow() {
        return {
          words: [
            {
              text: "ok",
              startSec: 0.1,
              endSec: 0.3,
              confidenceNorm: 0.9,
              speakerId: "s".repeat(65),
            },
          ],
        };
      },
      dispose() {},
    };
    const { client, getStats } = createTestHarness({
      backend: longSpeakerBackend,
      idleTeardownMs: 20,
    });
    await client.loadModel(MANIFEST);
    const doc = await client.transcribe({ ...TRANSCRIBE_BASE });
    expect(doc.words[0]?.speakerId).toBe("s".repeat(64));
    expect(AsrTranscriptDocumentSchema.safeParse(doc).success).toBe(true);
    const metrics = await client.teardownNow();
    expect(metrics.retainedBufferCount).toBe(0);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 0, terminated: 1 });
  });

  it("reports LIMIT_EXCEEDED instead of WORKER_CRASHED for int53-overflowing job durations", async () => {
    const { client } = createTestHarness({ idleTeardownMs: 1_500 });
    await client.loadModel(MANIFEST);
    await expect(
      client.transcribe({
        jobId: "job-overflow",
        assetSha256: "f".repeat(64),
        sourceRateHz: ASR_SAMPLE_RATE_HZ,
        totalSamples: ASR_SAMPLE_RATE_HZ * 20_000_000,
        windowSec: 1,
        overlapSec: 0,
      }),
    ).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await client.teardownNow();
  });
});
