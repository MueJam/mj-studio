import {
  type AudioSampleHandle,
  createMediabunnyAudioBackend,
} from "@muejam/media-engine/audio-dsp";
import {
  decodePeakMipmapBinary,
  type IAudioChunkSource,
  type IIngestBlobStore,
  type IngestMediaMetadata,
  type IProxyWriteStream,
  ingestMediaAsset,
  type PeakMipmapWriteResult,
  type ProxyStreamChunk,
  type ProxyTranscodeResult,
  probeMediaAssetWithMediabunny,
  shouldGenerateProxy,
} from "@muejam/media-engine/ingest";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type {
  MediaIngestRequest,
  MediaIngestResponse,
  MediaIngestSuccess,
} from "./media-ingest-protocol";
import { reduceWaveformLevels } from "./waveform";

interface IngestWorkerScope {
  onmessage: ((event: MessageEvent<MediaIngestRequest>) => void) | null;
  postMessage(message: MediaIngestResponse, transfer?: Transferable[]): void;
}

const scope = self as unknown as IngestWorkerScope;
const MAX_PACKETS = 120_000;
const WAVEFORM_POINTS = 64;

interface BufferedStore {
  readonly store: IIngestBlobStore;
  peaksBytes(): Uint8Array | null;
  proxyBytes(): Uint8Array | null;
}

function createBufferedIngestStore(): BufferedStore {
  const chunks = new Map<number, Uint8Array>();
  let peaks: Uint8Array | null = null;
  const store: IIngestBlobStore = {
    hasProxy: async () => false,
    openProxyStream: async (): Promise<IProxyWriteStream> => ({
      writable: new WritableStream<ProxyStreamChunk>({
        write(chunk) {
          chunks.set(chunk.position, chunk.data.slice());
        },
      }),
      commit: async () => undefined,
      abort: async () => {
        chunks.clear();
      },
    }),
    writePeaks: async (_assetSha256: string, bytes: Uint8Array) => {
      peaks = bytes.slice();
    },
  };
  return {
    store,
    peaksBytes: () => peaks,
    proxyBytes: () => {
      if (chunks.size === 0) return null;
      const entries = [...chunks.entries()].sort((a, b) => a[0] - b[0]);
      let total = 0;
      for (const [position, data] of entries) total = Math.max(total, position + data.byteLength);
      const merged = new Uint8Array(total);
      for (const [position, data] of entries) merged.set(data, position);
      return merged;
    },
  };
}

async function* iterateAudioWindow(
  sink: { samples(startSec: number, endSec: number): AsyncIterable<AudioSampleHandle> },
  startSec: number,
  endSec: number,
  signal?: AbortSignal,
): AsyncIterable<AudioSampleHandle> {
  if (signal?.aborted) throw new DOMException("Ingest aborted.", "AbortError");
  for await (const sample of sink.samples(startSec, endSec)) yield sample;
}

function createAudioChunkSource(durationSec: number): IAudioChunkSource {
  return {
    async *openAudioChunks(source, signal) {
      const backend = createMediabunnyAudioBackend();
      const opened = await backend.openTrackSink(source, signal);
      try {
        if (opened.sink === null) return;
        const maxSec = Math.max(durationSec, 0.001);
        for (let startSec = 0; startSec < maxSec; startSec += 3) {
          const endSec = Math.min(maxSec, startSec + 3);
          yield* iterateAudioWindow(opened.sink, startSec, endSec, signal);
        }
      } finally {
        opened.dispose();
      }
    },
  };
}

function downsampleWaveform(peaksBytes: Uint8Array | null): number[] {
  if (peaksBytes === null) return [];
  try {
    const pyramid = decodePeakMipmapBinary(peaksBytes);
    return reduceWaveformLevels(pyramid.levels, WAVEFORM_POINTS);
  } catch {
    return [];
  }
}

function toTransferable(bytes: Uint8Array | null): ArrayBuffer | null {
  if (bytes === null) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

interface IngestRunResult {
  readonly metadata: IngestMediaMetadata;
  readonly proxy: ProxyTranscodeResult;
  readonly peaks: PeakMipmapWriteResult;
  readonly peaksBytes: Uint8Array | null;
  readonly proxyBytes: Uint8Array | null;
}

async function runIngest(file: File, allowProxy: boolean): Promise<IngestRunResult> {
  const report = await probeMediaAssetWithMediabunny(file, { maxPackets: MAX_PACKETS });
  const metadata = report.metadata;
  if (metadata.video === null && metadata.audio === null) {
    throw new Error("No video or audio track found.");
  }
  const durationFlicks = Math.max(
    metadata.containerDurationFlicks,
    metadata.video?.durationFlicks ?? 0,
    metadata.audio?.durationFlicks ?? 0,
  );
  const audioDurationSec = (metadata.audio?.durationFlicks ?? durationFlicks) / FLICKS_PER_SECOND;
  const demuxer = {
    inspectAndIndex: async () => report,
  };
  const run = async (withProxy: boolean): Promise<IngestRunResult> => {
    const buffered = createBufferedIngestStore();
    const proxyIngest =
      withProxy && shouldGenerateProxy(metadata.video) && typeof VideoEncoder !== "undefined"
        ? "local-720p-h264"
        : "skip-or-cloud";
    const result = await ingestMediaAsset({
      assetSha256: "0".repeat(64),
      source: file,
      proxyIngest,
      blobStore: buffered.store,
      audioSource: createAudioChunkSource(audioDurationSec),
      demuxer,
      signal: undefined,
    });
    return {
      metadata,
      proxy: result.proxy,
      peaks: result.peaks,
      peaksBytes: buffered.peaksBytes(),
      proxyBytes: buffered.proxyBytes(),
    };
  };
  try {
    return await run(allowProxy);
  } catch (error) {
    if (allowProxy) return run(false);
    throw error;
  }
}

async function handleRequest(request: MediaIngestRequest): Promise<void> {
  const base = { requestId: request.requestId };
  try {
    const result = await runIngest(request.file, true);
    const peaksBuffer = toTransferable(result.peaksBytes);
    const proxyBuffer = toTransferable(result.proxyBytes);
    const response: MediaIngestSuccess = {
      ...base,
      ok: true,
      metadata: result.metadata,
      proxy: result.proxy,
      peaks: result.peaks,
      peaksBytes: peaksBuffer,
      proxyBytes: proxyBuffer,
      waveform: downsampleWaveform(result.peaksBytes),
    };
    const transfer: Transferable[] = [];
    if (peaksBuffer !== null) transfer.push(peaksBuffer);
    if (proxyBuffer !== null) transfer.push(proxyBuffer);
    scope.postMessage(response, transfer);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read this media file.";
    scope.postMessage({ ...base, ok: false, message });
  }
}

scope.onmessage = (event: MessageEvent<MediaIngestRequest>) => {
  void handleRequest(event.data);
};
