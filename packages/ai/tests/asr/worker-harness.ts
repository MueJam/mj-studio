import {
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
  StreamingSha256,
} from "../../src/asr/index";

const MODEL_BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const MODEL_HASH = (() => {
  const h = new StreamingSha256();
  h.update(MODEL_BYTES);
  return h.digestHex();
})();

export const MANIFEST: AsrModelManifest = {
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

export function createTestHarness(options?: {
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
  let deviceRequests = 0;
  const gpuLifecycle = new AsrGpuLifecycle({
    adapter: {
      requestDevice: async () => {
        deviceRequests += 1;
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
    dispose() {},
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
    getHost: () => workerHost,
    getStats: () => ({ gpuDestroyed, bufDestroyed, terminated }),
    getDeviceRequestCount: () => deviceRequests,
    gpuLifecycle,
  };
}
