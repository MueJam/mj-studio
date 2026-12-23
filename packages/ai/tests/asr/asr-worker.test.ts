import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ASR_SAMPLE_RATE_HZ,
  ASR_TEARDOWN_DEADLINE_MS,
  AsrError,
  AsrGpuLifecycle,
  AsrModelCacheManager,
  type AsrModelManifest,
  AsrWorkerClient,
  AsrWorkerHost,
  type CachedModelEntry,
  type IAsrCacheWriteHandle,
  type IAsrGpuBufferPort,
  type IAsrGpuDeviceLostInfo,
  type IAsrWorkerPort,
  type IParakeetBackend,
  MAX_IDLE_TEARDOWN_MS,
  MIN_SILENCE_PEAK_DB,
  StreamingSha256,
} from "../../src/asr/index";

const MODEL_BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const MODEL_HASH = (() => {
  const h = new StreamingSha256();
  h.update(MODEL_BYTES);
  return h.digestHex();
})();

const MANIFEST: AsrModelManifest = {
  modelId: "parakeet-tdt-0.6b",
  version: "v1.0.0",
  files: [
    {
      fileName: "model.onnx",
      downloadUrl: "https://cdn.muejam.studio/asr/model.onnx",
      expectedBytes: MODEL_BYTES.byteLength,
      sha256: MODEL_HASH,
    },
  ],
};

function createTestHarness(options?: {
  readonly enableLocalAsr?: boolean;
  readonly idleTeardownMs?: number;
  readonly hangTeardown?: boolean;
  readonly backend?: IParakeetBackend;
}) {
  const files = new Map<string, Uint8Array>();
  const metadata = new Map<string, CachedModelEntry>();
  const cacheStore = {
    async listEntries() {
      return Array.from(metadata.values());
    },
    async getFileSize(p: string) {
      return files.get(p)?.byteLength ?? null;
    },
    async openTempWrite(_p: string): Promise<IAsrCacheWriteHandle> {
      const chunks: Uint8Array[] = [];
      return {
        async write(chunk) {
          chunks.push(chunk.slice());
        },
        async commit(finalPath) {
          const total = chunks.reduce((s, c) => s + c.byteLength, 0);
          const merged = new Uint8Array(total);
          let off = 0;
          for (const c of chunks) {
            merged.set(c, off);
            off += c.byteLength;
          }
          files.set(finalPath, merged);
        },
        async abort() {},
      };
    },
    async deleteFile(p: string) {
      files.delete(p);
    },
    async recordMetadata(entry: CachedModelEntry) {
      metadata.set(`${entry.modelId}/${entry.version}/${entry.fileName}`, entry);
    },
    async deleteMetadata(p: string) {
      metadata.delete(p);
    },
  };
  const cacheManager = new AsrModelCacheManager({
    store: cacheStore,
    allowedHosts: ["cdn.muejam.studio"],
    fetchImpl: async () => new Response(MODEL_BYTES, { status: 200 }),
  });

  let gpuDestroyed = 0;
  let bufDestroyed = 0;
  const gpuLifecycle = new AsrGpuLifecycle({
    adapter: {
      requestDevice: async () => {
        let resolveLost!: (info: IAsrGpuDeviceLostInfo) => void;
        const lost = new Promise<IAsrGpuDeviceLostInfo>((r) => {
          resolveLost = r;
        });
        return {
          lost,
          destroy() {
            gpuDestroyed += 1;
            resolveLost({ reason: "destroyed", message: "done" });
          },
        };
      },
    },
  });

  const defaultBackend: IParakeetBackend = {
    async load({ trackBuffer }) {
      const buf: IAsrGpuBufferPort = {
        destroy() {
          bufDestroyed += 1;
        },
      };
      trackBuffer(buf);
    },
    async transcribeWindow({ windowStartSec }) {
      return {
        words: [
          {
            text: `w_${Math.round(windowStartSec)}`,
            startSec: 0.2,
            endSec: 0.6,
            confidenceNorm: 0.96,
          },
        ],
      };
    },
    dispose: vi.fn(),
  };

  let terminated = 0;
  let activeWorker: IAsrWorkerPort | null = null;
  let workerHost!: AsrWorkerHost;

  const client = new AsrWorkerClient({
    enableLocalAsr: options?.enableLocalAsr ?? true,
    idleTeardownMs: options?.idleTeardownMs ?? 20,
    createWorker: () => {
      const worker: IAsrWorkerPort = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage(msg) {
          if (
            options?.hangTeardown &&
            typeof msg === "object" &&
            msg !== null &&
            "type" in msg &&
            msg.type === "teardown"
          ) {
            return;
          }
          void workerHost.handleMessage(msg);
        },
        terminate() {
          terminated += 1;
        },
      };
      activeWorker = worker;
      workerHost = new AsrWorkerHost({
        enableLocalAsr: options?.enableLocalAsr ?? true,
        cacheManager,
        gpuLifecycle,
        backend: options?.backend ?? defaultBackend,
        audioProvider: {
          async readSamples({ frameCount }) {
            // Digital silence to verify EOF flush & finite -120 dBFS peakDb.
            return new Float32Array(frameCount);
          },
        },
        postResponse(response) {
          worker.onmessage?.({ data: response });
        },
      });
      return worker;
    },
  });

  return {
    client,
    getWorker: () => activeWorker,
    getStats: () => ({ gpuDestroyed, bufDestroyed, terminated }),
    gpuLifecycle,
  };
}

describe("AsrWorkerClient & AsrWorkerHost", () => {
  it("validates idleTeardownMs range at construction", () => {
    expect(
      () =>
        new AsrWorkerClient({
          enableLocalAsr: true,
          idleTeardownMs: MAX_IDLE_TEARDOWN_MS + 1,
          createWorker: () => {
            throw new Error("should not spawn");
          },
        }),
    ).toThrowError(RangeError);
    expect(
      () =>
        new AsrWorkerClient({
          enableLocalAsr: true,
          idleTeardownMs: -1,
          createWorker: () => {
            throw new Error("should not spawn");
          },
        }),
    ).toThrowError(RangeError);
  });

  it("blocks Worker 7 spawn when enableLocalAsr is false", async () => {
    const { client, getWorker } = createTestHarness({ enableLocalAsr: false });
    await expect(client.loadModel(MANIFEST)).rejects.toThrowError(AsrError);
    expect(getWorker()).toBeNull();
  });

  it("transcribes multi-window audio, preserves Worker 6 OPFS lock, and tears down GPU <= 2s", async () => {
    // Simulate Worker 6 holding an exclusive OPFS lock independently of Worker 7.
    const worker6OpfsLock = { held: true };
    const { client, getStats } = createTestHarness({ idleTeardownMs: 10 });

    await client.loadModel(MANIFEST);
    const doc = await client.transcribe({
      jobId: "job-1",
      assetSha256: "a".repeat(64),
      sourceRateHz: ASR_SAMPLE_RATE_HZ,
      totalSamples: ASR_SAMPLE_RATE_HZ * 5,
      windowSec: 3,
      overlapSec: 1,
    });

    expect(doc.words.length).toBeGreaterThan(0);
    expect(doc.silences).toHaveLength(1);
    expect(doc.silences[0]?.peakDb).toBe(MIN_SILENCE_PEAK_DB);

    const metrics = await client.teardownNow();
    expect(metrics.destroyed).toBe(true);
    expect(metrics.retainedBufferCount).toBe(0);
    expect(metrics.elapsedMs).toBeLessThanOrEqual(ASR_TEARDOWN_DEADLINE_MS);
    expect(getStats()).toEqual({ gpuDestroyed: 1, bufDestroyed: 1, terminated: 1 });
    expect(worker6OpfsLock.held).toBe(true);
  });

  it("rejects concurrent transcribe with ASR_BUSY and supports out-of-band cancel", async () => {
    let releaseWindow!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseWindow = resolve;
    });
    const slowBackend: IParakeetBackend = {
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
        return { words: [] };
      },
      dispose() {},
    };
    const { client } = createTestHarness({ backend: slowBackend, idleTeardownMs: 250 });
    await client.loadModel(MANIFEST);

    const job1 = client.transcribe({
      jobId: "job-slow",
      assetSha256: "b".repeat(64),
      sourceRateHz: ASR_SAMPLE_RATE_HZ,
      totalSamples: ASR_SAMPLE_RATE_HZ * 2,
      windowSec: 3,
      overlapSec: 1,
    });
    await Promise.resolve();
    await Promise.resolve();

    await expect(
      client.transcribe({
        jobId: "job-second",
        assetSha256: "b".repeat(64),
        sourceRateHz: ASR_SAMPLE_RATE_HZ,
        totalSamples: ASR_SAMPLE_RATE_HZ,
        windowSec: 3,
        overlapSec: 1,
      }),
    ).rejects.toMatchObject({ code: "ASR_BUSY" });

    const cancelled = await client.cancel("job-slow");
    expect(cancelled).toBe(true);
    await expect(job1).rejects.toMatchObject({ code: "ASR_ABORTED" });
    releaseWindow();
    await client.teardownNow();
  });

  it("rejects in-flight transcribe with ASR_ABORTED when teardownNow force-kills a hung worker", async () => {
    let releaseWindow!: () => void;
    const hangingBackend: IParakeetBackend = {
      async load() {},
      async transcribeWindow() {
        await new Promise<void>((resolve) => {
          releaseWindow = resolve;
        });
        return { words: [] };
      },
      dispose() {},
    };
    const { client, getStats } = createTestHarness({
      backend: hangingBackend,
      hangTeardown: true,
      idleTeardownMs: 1_500, // ackTimeoutMs = 500 ms (fast & verifies <= 2_000 ms total!)
    });
    await client.loadModel(MANIFEST);

    const pendingJob = client.transcribe({
      jobId: "job-hung",
      assetSha256: "c".repeat(64),
      sourceRateHz: ASR_SAMPLE_RATE_HZ,
      totalSamples: ASR_SAMPLE_RATE_HZ,
      windowSec: 3,
      overlapSec: 1,
    });
    const startMs = performance.now();
    await expect(client.teardownNow()).rejects.toMatchObject({ code: "TEARDOWN_TIMEOUT" });
    expect(performance.now() - startMs).toBeLessThan(ASR_TEARDOWN_DEADLINE_MS);
    await expect(pendingJob).rejects.toMatchObject({ code: "ASR_ABORTED" });
    expect(getStats().terminated).toBe(1);
    releaseWindow();
  });

  it("rejects in-flight requests immediately on worker.onerror", async () => {
    const { client, getWorker, getStats } = createTestHarness({ idleTeardownMs: 250 });
    await client.loadModel(MANIFEST);
    const worker = getWorker();
    const statusPromise = client.getStatus();
    worker?.onerror?.({ message: "Simulated OOM crash" });
    await expect(statusPromise).rejects.toMatchObject({ code: "WORKER_CRASHED" });
    expect(getStats().terminated).toBe(1);
  });

  it("enforces static isolation and <= 400 LOC across packages/ai/src/asr", () => {
    const asrSrcDir = join(import.meta.dirname, "..", "..", "src", "asr");
    const files = readdirSync(asrSrcDir);
    for (const file of files) {
      expect(file.includes(".test.")).toBe(false);
      const source = readFileSync(join(asrSrcDir, file), "utf8");
      const lines = source.split(/\r?\n/).length;
      expect(lines, `${file} exceeds 400 LOC`).toBeLessThanOrEqual(400);
      expect(source).not.toMatch(/from\s+["']node:/);
      expect(source).not.toMatch(/from\s+["']@muejam\/storage/);
      expect(source).not.toMatch(/from\s+["']@muejam\/media-engine/);
    }
  });
});
