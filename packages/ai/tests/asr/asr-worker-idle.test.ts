import { describe, expect, it } from "vitest";
import { ASR_SAMPLE_RATE_HZ, AsrError, type IParakeetBackend } from "../../src/asr/index";
import { createTestHarness, MANIFEST } from "./worker-harness";

function sleepMs(durationMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

function createGatedBackend(): { backend: IParakeetBackend; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const backend: IParakeetBackend = {
    async load() {},
    async transcribeWindow({ signal }) {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => reject(new AsrError("ASR_ABORTED", "aborted"));
        signal.addEventListener("abort", onAbort, { once: true });
        void gate.then(() => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        });
      });
      return { words: [{ text: "kept", startSec: 0.1, endSec: 0.4, confidenceNorm: 0.9 }] };
    },
    dispose() {},
  };
  return { backend, release };
}

describe("AsrWorkerClient idle teardown scheduling", () => {
  it("never tears down a running job when a concurrent transcribe fails fast with ASR_BUSY", async () => {
    const { backend, release } = createGatedBackend();
    const { client, getStats } = createTestHarness({ backend, idleTeardownMs: 10 });
    await client.loadModel(MANIFEST);

    const jobA = client.transcribe({
      jobId: "job-a",
      assetSha256: "d".repeat(64),
      sourceRateHz: ASR_SAMPLE_RATE_HZ,
      totalSamples: ASR_SAMPLE_RATE_HZ,
      windowSec: 3,
      overlapSec: 1,
    });
    await sleepMs(5);
    await expect(
      client.transcribe({
        jobId: "job-b",
        assetSha256: "d".repeat(64),
        sourceRateHz: ASR_SAMPLE_RATE_HZ,
        totalSamples: ASR_SAMPLE_RATE_HZ,
        windowSec: 3,
        overlapSec: 1,
      }),
    ).rejects.toMatchObject({ code: "ASR_BUSY" });

    // Wait well past idleTeardownMs: job A must survive.
    await sleepMs(80);
    expect(getStats().terminated).toBe(0);
    release();
    const doc = await jobA;
    expect(doc.words.map((w) => w.text)).toEqual(["kept"]);

    // Idle teardown then fires once nothing is in flight.
    await sleepMs(80);
    expect(getStats()).toMatchObject({ gpuDestroyed: 1, terminated: 1 });
  });

  it("schedules idle GPU teardown after loadModel when no transcribe follows", async () => {
    const { client, getStats } = createTestHarness({ idleTeardownMs: 10 });
    await client.loadModel(MANIFEST);
    expect(client.isWorkerAlive).toBe(true);
    await sleepMs(80);
    expect(client.isWorkerAlive).toBe(false);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 1, terminated: 1 });
  });

  it("rejects transcription jobs whose window count exceeds the bound", async () => {
    const { client } = createTestHarness({ idleTeardownMs: 10 });
    await client.loadModel(MANIFEST);
    await expect(
      client.transcribe({
        jobId: "job-huge",
        assetSha256: "e".repeat(64),
        sourceRateHz: ASR_SAMPLE_RATE_HZ,
        totalSamples: ASR_SAMPLE_RATE_HZ * 200_000,
        windowSec: 1,
        overlapSec: 0.9,
      }),
    ).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await client.teardownNow();
  });
});
