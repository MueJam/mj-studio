import type {
  MediaIngestPayload,
  MediaIngestRequest,
  MediaIngestResponse,
} from "./media-ingest-protocol";

const INGEST_TIMEOUT_MS = 120_000;

function toBytes(buffer: ArrayBuffer | null): Uint8Array | null {
  return buffer === null ? null : new Uint8Array(buffer);
}

export function runMediaIngest(file: File): Promise<MediaIngestPayload> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./media-ingest.worker.ts", import.meta.url), {
      type: "module",
    });
    const requestId = `ingest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;
    const cleanup = (): void => {
      window.clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      worker.terminate();
    };
    const finish = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
    };
    const onMessage = (event: MessageEvent<MediaIngestResponse>): void => {
      const data = event.data;
      if (data.requestId !== requestId) return;
      finish();
      if (!data.ok) {
        reject(new Error(data.message));
        return;
      }
      resolve({
        metadata: data.metadata,
        proxy: data.proxy,
        peaks: data.peaks,
        peaksBytes: toBytes(data.peaksBytes),
        proxyBytes: toBytes(data.proxyBytes),
        waveform: data.waveform,
      });
    };
    const onError = (event: ErrorEvent): void => {
      finish();
      reject(new Error(event.message || "Media ingest worker failed."));
    };
    const timer = window.setTimeout(() => {
      finish();
      reject(new Error("Media import timed out."));
    }, INGEST_TIMEOUT_MS);
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    const request: MediaIngestRequest = { requestId, file };
    worker.postMessage(request);
  });
}
