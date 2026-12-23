import type {
  ExportContainerExt,
  ExportStreamChunk,
  IAudioExportEncoder,
  IEncodedExportPacket,
  IExportAudioData,
  IExportAudioSource,
  IExportBackend,
  IExportBlobStore,
  IExportFrameRenderer,
  IExportMuxOutput,
  IExportVideoFrame,
  IExportWriteStream,
  IVideoExportEncoder,
  StereoPcmChunk,
} from "../../../src/export/types";

type ChunkListener = (
  chunk: IEncodedExportPacket,
  metadata?: Record<string, unknown>,
) => Promise<void>;

export interface MockExportRecorder {
  readonly lifecycle: string[];
  maxVideoQueueBeforeSubmit: number;
  maxAudioQueueBeforeSubmit: number;
  videoFramesOpened: number;
  videoFramesClosed: number;
  audioDataOpened: number;
  audioDataClosed: number;
  videoPacketsSubmitted: number;
  audioPacketsSubmitted: number;
  videoTimestampsUs: number[];
  audioTimestampsUs: number[];
  committedExports: string[];
  abortedExports: string[];
  deletedExports: string[];
  latePacketsDropped: number;
  readonly listenerCounts: { video: number; audio: number };
}

export function createMockRecorder(): MockExportRecorder {
  return {
    lifecycle: [],
    maxVideoQueueBeforeSubmit: 0,
    maxAudioQueueBeforeSubmit: 0,
    videoFramesOpened: 0,
    videoFramesClosed: 0,
    audioDataOpened: 0,
    audioDataClosed: 0,
    videoPacketsSubmitted: 0,
    audioPacketsSubmitted: 0,
    videoTimestampsUs: [],
    audioTimestampsUs: [],
    committedExports: [],
    abortedExports: [],
    deletedExports: [],
    latePacketsDropped: 0,
    listenerCounts: { video: 0, audio: 0 },
  };
}

export function createMockBlobStore(rec: MockExportRecorder): IExportBlobStore {
  return {
    async openExportStream(exportId: string, ext: ExportContainerExt): Promise<IExportWriteStream> {
      const key = `${exportId}.${ext}`;
      return {
        writable: new WritableStream<ExportStreamChunk>(),
        async commit() {
          rec.lifecycle.push("stream.commit");
          rec.committedExports.push(key);
        },
        async abort() {
          rec.lifecycle.push("stream.abort");
          rec.abortedExports.push(key);
        },
      };
    },
  };
}

export function createMockFrameRenderer(rec: MockExportRecorder): IExportFrameRenderer {
  return {
    async renderFrameAtIndex(_idx, timestampUs, durationUs): Promise<IExportVideoFrame> {
      rec.videoFramesOpened += 1;
      let closed = false;
      return {
        timestamp: timestampUs,
        duration: durationUs,
        displayWidth: 1920,
        displayHeight: 1080,
        close() {
          if (!closed) {
            closed = true;
            rec.videoFramesClosed += 1;
          }
        },
      };
    },
  };
}

export function createSineAudioSource(
  durationSec: number,
  sampleRateHz = 48_000,
  dbfs = -20.0,
  chunkFrames = 48_000,
): IExportAudioSource {
  const totalFrames = Math.round(durationSec * sampleRateHz);
  const amp = 10 ** (dbfs / 20);
  const omega = (2 * Math.PI * 997) / sampleRateHz;
  return {
    sampleRateHz,
    async *openPass(): AsyncIterable<StereoPcmChunk> {
      for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
        const count = Math.min(chunkFrames, totalFrames - offset);
        const left = new Float32Array(count);
        const right = new Float32Array(count);
        for (let i = 0; i < count; i += 1) {
          const s = amp * Math.sin(omega * (offset + i));
          left[i] = s;
          right[i] = s;
        }
        yield { left, right, frameCount: count, startFrame: offset, sampleRateHz };
      }
    },
  };
}

function makeFakeQueue(
  kind: "video" | "audio",
  rec: MockExportRecorder,
  threshold: number,
  failOnSubmit?: number,
  onFatalError?: (err: unknown) => void,
) {
  let queueSize = 0;
  let submits = 0;
  const listeners = new Set<() => void>();
  const drain = (): void => {
    queueSize = Math.max(0, queueSize - 2);
    for (const fn of [...listeners]) fn();
  };
  return {
    get queueSize() {
      return queueSize;
    },
    onSubmit(timestampUs: number): void {
      submits += 1;
      if (kind === "video") {
        rec.maxVideoQueueBeforeSubmit = Math.max(rec.maxVideoQueueBeforeSubmit, queueSize);
        rec.videoTimestampsUs.push(timestampUs);
      } else {
        rec.maxAudioQueueBeforeSubmit = Math.max(rec.maxAudioQueueBeforeSubmit, queueSize);
        rec.audioTimestampsUs.push(timestampUs);
      }
      queueSize += 1;
      if (failOnSubmit !== undefined && submits === failOnSubmit && onFatalError !== undefined) {
        queueMicrotask(() => onFatalError(new Error(`fatal ${kind} encoder error`)));
        return;
      }
      if (queueSize > threshold) {
        queueMicrotask(drain);
      }
    },
    drainAll(): void {
      queueSize = 0;
      for (const fn of [...listeners]) fn();
    },
    addEventListener(_type: "dequeue", fn: () => void): void {
      listeners.add(fn);
      rec.listenerCounts[kind] = listeners.size;
    },
    removeEventListener(_type: "dequeue", fn: () => void): void {
      listeners.delete(fn);
      rec.listenerCounts[kind] = listeners.size;
    },
  };
}

export interface MockBackendOptions {
  readonly failVideoOnSubmit?: number;
  readonly failMuxOnPacket?: number;
  readonly abortAtVideoSubmit?: { controller: AbortController; atFrame: number };
}

function makeMockMuxOutput(rec: MockExportRecorder, failMuxOnPacket?: number): IExportMuxOutput {
  let finalized = false;
  let muxPackets = 0;
  return {
    async start() {
      rec.lifecycle.push("output.start");
    },
    async addEncodedVideoPacket() {
      if (finalized) throw new Error("packet after finalize");
      muxPackets += 1;
      if (failMuxOnPacket === muxPackets) {
        throw new Error("simulated mux write failure");
      }
      rec.videoPacketsSubmitted += 1;
    },
    async addEncodedAudioPacket() {
      if (finalized) throw new Error("packet after finalize");
      muxPackets += 1;
      rec.audioPacketsSubmitted += 1;
    },
    async finalize() {
      finalized = true;
      rec.lifecycle.push("output.finalize");
    },
    async cancel() {
      if (finalized) throw new Error("cannot cancel finalized output");
      rec.lifecycle.push("output.cancel");
    },
  };
}

function makeMockAudioData(
  rec: MockExportRecorder,
  left: Float32Array,
  timestampUs: number,
  sampleRateHz: number,
): IExportAudioData {
  rec.audioDataOpened += 1;
  let closed = false;
  return {
    timestamp: timestampUs,
    numberOfFrames: left.length,
    sampleRate: sampleRateHz,
    numberOfChannels: 2,
    close() {
      if (!closed) {
        closed = true;
        rec.audioDataClosed += 1;
      }
    },
  };
}

function makeMockVideoEncoder(
  rec: MockExportRecorder,
  vq: ReturnType<typeof makeFakeQueue>,
  makePacket: (timestamp: number) => IEncodedExportPacket,
  getOnVideoChunk: () => ChunkListener,
  abortTrigger?: { controller: AbortController; atFrame: number },
): IVideoExportEncoder {
  return {
    get encodeQueueSize() {
      return vq.queueSize;
    },
    encode(frame) {
      vq.onSubmit(frame.timestamp);
      if (abortTrigger && rec.videoTimestampsUs.length === abortTrigger.atFrame) {
        abortTrigger.controller.abort(new Error("caller cancelled"));
      }
      void getOnVideoChunk()(makePacket(frame.timestamp));
    },
    async flush() {
      vq.drainAll();
    },
    close() {
      rec.lifecycle.push("videoEncoder.close");
    },
    addEventListener: vq.addEventListener,
    removeEventListener: vq.removeEventListener,
  };
}

function resolveMockCodecs(pipeline: string, hasAudio: boolean) {
  const isMp4 = pipeline === "webcodecs-mp4";
  const audioCodec = hasAudio ? (isMp4 ? "mp4a.40.2" : "opus") : null;
  return {
    containerExt: (isMp4 ? "mp4" : "webm") as ExportContainerExt,
    videoCodec: isMp4 ? "avc1.640028" : "vp09.00.40.08",
    audioCodec,
  };
}

export function createMockExportBackend(
  rec: MockExportRecorder,
  opts?: MockBackendOptions,
): IExportBackend {
  return {
    async createOutputAndEncoders(params) {
      let onVideoChunk: ChunkListener = async () => undefined;
      let onAudioChunk: ChunkListener = async () => undefined;
      const makePacket = (timestamp: number): IEncodedExportPacket => ({
        byteLength: 1024,
        timestamp,
        duration: 33_333,
        type: "key",
        copyTo(dest) {
          dest.fill(1);
        },
      });
      const vq = makeFakeQueue("video", rec, 6, opts?.failVideoOnSubmit, params.onFatalError);
      const aq = makeFakeQueue("audio", rec, 8);
      const videoEncoder = makeMockVideoEncoder(
        rec,
        vq,
        makePacket,
        () => onVideoChunk,
        opts?.abortAtVideoSubmit,
      );
      const audioEncoder: IAudioExportEncoder = {
        get encodeQueueSize() {
          return aq.queueSize;
        },
        encode(data) {
          aq.onSubmit(data.timestamp);
          void onAudioChunk(makePacket(data.timestamp));
        },
        async flush() {
          aq.drainAll();
        },
        close() {
          rec.lifecycle.push("audioEncoder.close");
        },
        addEventListener: aq.addEventListener,
        removeEventListener: aq.removeEventListener,
      };
      const codecs = resolveMockCodecs(params.pipeline, params.hasAudio);
      return {
        ...codecs,
        videoEncoder,
        audioEncoder: params.hasAudio ? audioEncoder : null,
        output: makeMockMuxOutput(rec, opts?.failMuxOnPacket),
        connectOnVideoChunk: (h) => {
          onVideoChunk = h;
        },
        connectOnAudioChunk: (h) => {
          onAudioChunk = h;
        },
        createAudioData: (left, _right, timestampUs, sampleRateHz) =>
          makeMockAudioData(rec, left, timestampUs, sampleRateHz),
      };
    },
  };
}
