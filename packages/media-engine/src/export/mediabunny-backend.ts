import {
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
  WebMOutputFormat,
} from "mediabunny";
import type { ExportPipelineMode } from "../capabilities/types";
import {
  DEFAULT_EXPORT_STREAM_CHUNK_BYTES,
  type ExportContainerExt,
  ExportError,
  type IAudioExportEncoder,
  type IEncodedExportPacket,
  type IExportAudioData,
  type IExportBackend,
  type IExportMuxOutput,
  type IExportWriteStream,
  type IVideoExportEncoder,
} from "./types";

const MICROSECONDS_PER_SECOND = 1_000_000;
const DEFAULT_VP9_CODEC = "vp09.00.40.08";
const DEFAULT_AAC_CODEC = "mp4a.40.2";
const DEFAULT_OPUS_CODEC = "opus";

type ChunkListener = (
  chunk: IEncodedExportPacket,
  metadata?: Record<string, unknown>,
) => Promise<void>;

/**
 * Selects the H.264/AVC codec level dynamically from `(widthPx, heightPx, fps)`
 * (`L4.0 <= 1080p30`, `L4.2 <= 1080p60`, `L5.1 > 1080p60 / 4K`).
 */
export function selectAvcCodecString(
  widthPx: number,
  heightPx: number,
  fps: number,
  profile: "64" | "4d" = "64",
): string {
  const macroblocksPerFrame = Math.ceil(widthPx / 16) * Math.ceil(heightPx / 16);
  const macroblocksPerSec = macroblocksPerFrame * fps;
  // L4.0: 8,192 MBs/frame & 245,760 MBs/s (1080p30).
  if (macroblocksPerFrame <= 8_192 && macroblocksPerSec <= 245_760) {
    return `avc1.${profile}0028`;
  }
  // L4.2: 8,704 MBs/frame & 522,240 MBs/s (1080p60).
  if (macroblocksPerFrame <= 8_704 && macroblocksPerSec <= 522_240) {
    return `avc1.${profile}002a`;
  }
  // L5.1: up to 4K (36,864 MBs/frame & 983,040 MBs/s).
  return `avc1.${profile}0033`;
}

/**
 * Resolves the video encoder configuration, honoring optional overrides and falling
 * back from H.264 High (`64`) to Main (`4d`) via `VideoEncoder.isConfigSupported()`.
 */
export async function resolveVideoEncodeConfig(params: {
  readonly pipeline: Exclude<ExportPipelineMode, "cloud-render-p1">;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fps: number;
  readonly videoBitrateBps: number;
  readonly videoCodecOverride?: string | undefined;
  readonly isConfigSupported?: (cfg: VideoEncoderConfig) => Promise<{ supported?: boolean }>;
}): Promise<VideoEncoderConfig> {
  const base = {
    width: params.widthPx,
    height: params.heightPx,
    bitrate: params.videoBitrateBps,
    framerate: params.fps,
  };
  if (params.pipeline === "webcodecs-webm") {
    return { ...base, codec: params.videoCodecOverride ?? DEFAULT_VP9_CODEC };
  }
  const avcFormat = { avc: { format: "avc" as const } };
  if (params.videoCodecOverride !== undefined) {
    return { ...base, codec: params.videoCodecOverride, ...avcFormat };
  }
  const highCfg: VideoEncoderConfig = {
    ...base,
    codec: selectAvcCodecString(params.widthPx, params.heightPx, params.fps, "64"),
    ...avcFormat,
  };
  const mainCfg: VideoEncoderConfig = {
    ...base,
    codec: selectAvcCodecString(params.widthPx, params.heightPx, params.fps, "4d"),
    ...avcFormat,
  };
  const checker =
    params.isConfigSupported ??
    (typeof VideoEncoder === "function"
      ? (cfg: VideoEncoderConfig) => VideoEncoder.isConfigSupported(cfg)
      : undefined);
  if (checker === undefined) return highCfg;
  const highRes = await checker(highCfg);
  if (highRes.supported) return highCfg;
  const mainRes = await checker(mainCfg);
  if (mainRes.supported) return mainCfg;
  throw new ExportError(
    "ENCODER_ERROR",
    `No supported H.264 VideoEncoder config for ${params.widthPx}x${params.heightPx}@${params.fps}fps.`,
  );
}

function toArrayBufferUint8(data: Uint8Array): Uint8Array<ArrayBuffer> {
  if (data.buffer instanceof ArrayBuffer) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  const copy = new Uint8Array(new ArrayBuffer(data.byteLength));
  copy.set(data);
  return copy;
}

/**
 * Adapts `IExportWriteStream.writable` cleanly to `StreamTarget`'s `WritableStream<StreamTargetChunk>`
 * without `as unknown as` double casts, copying only if a chunk is backed by `SharedArrayBuffer`.
 */
function createStreamTargetWritable(
  exportStream: IExportWriteStream,
): WritableStream<StreamTargetChunk> {
  const writer = exportStream.writable.getWriter();
  return new WritableStream<StreamTargetChunk>({
    async write(chunk) {
      await writer.write({
        type: "write",
        data: toArrayBufferUint8(chunk.data),
        position: chunk.position,
      });
    },
    async close() {
      try {
        await writer.close();
      } finally {
        writer.releaseLock();
      }
    },
    async abort(reason) {
      try {
        await writer.abort(reason);
      } finally {
        writer.releaseLock();
      }
    },
  });
}

function createMediabunnyMux(params: {
  readonly pipeline: Exclude<ExportPipelineMode, "cloud-render-p1">;
  readonly hasAudio: boolean;
  readonly exportStream: IExportWriteStream;
}): { readonly output: IExportMuxOutput; readonly containerExt: ExportContainerExt } {
  const isMp4 = params.pipeline === "webcodecs-mp4";
  const target = new StreamTarget(createStreamTargetWritable(params.exportStream), {
    chunked: true,
    chunkSize: DEFAULT_EXPORT_STREAM_CHUNK_BYTES,
  });
  const format = isMp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat();
  const output = new Output({ format, target });
  const videoSource = new EncodedVideoPacketSource(isMp4 ? "avc" : "vp9");
  output.addVideoTrack(videoSource, { rotation: 0, flip: false });
  const audioSource = params.hasAudio ? new EncodedAudioPacketSource(isMp4 ? "aac" : "opus") : null;
  if (audioSource !== null) {
    output.addAudioTrack(audioSource);
  }

  return {
    containerExt: isMp4 ? "mp4" : "webm",
    output: {
      start: () => output.start(),
      async addEncodedVideoPacket(chunk, metadata) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        const packet = new EncodedPacket(
          bytes,
          chunk.type,
          chunk.timestamp / MICROSECONDS_PER_SECOND,
          (chunk.duration ?? 0) / MICROSECONDS_PER_SECOND,
        );
        await videoSource.add(packet, metadata);
      },
      async addEncodedAudioPacket(chunk, metadata) {
        if (audioSource === null) return;
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        const packet = new EncodedPacket(
          bytes,
          chunk.type,
          chunk.timestamp / MICROSECONDS_PER_SECOND,
          (chunk.duration ?? 0) / MICROSECONDS_PER_SECOND,
        );
        await audioSource.add(packet, metadata);
      },
      finalize: () => output.finalize(),
      cancel: () => output.cancel(),
    },
  };
}

function wrapVideoEncoder(config: VideoEncoderConfig, onFatalError: (err: unknown) => void) {
  let onChunk: ChunkListener | null = null;
  let encoderErr: unknown = null;
  const raw = new VideoEncoder({
    output: (chunk, metadata) => {
      if (onChunk !== null) {
        void onChunk(chunk, metadata as Record<string, unknown> | undefined);
      }
    },
    error: (err) => {
      encoderErr = err;
      onFatalError(err);
    },
  });
  try {
    raw.configure(config);
  } catch (err) {
    if (raw.state !== "closed") raw.close();
    throw err;
  }
  const encoder: IVideoExportEncoder = {
    get encodeQueueSize() {
      return raw.encodeQueueSize;
    },
    encode(frame, options) {
      if (encoderErr !== null) throw encoderErr;
      raw.encode(frame as VideoFrame, options);
    },
    async flush() {
      await raw.flush();
      if (encoderErr !== null) throw encoderErr;
    },
    close() {
      if (raw.state !== "closed") raw.close();
    },
    addEventListener: (type, listener) => raw.addEventListener(type, listener),
    removeEventListener: (type, listener) => raw.removeEventListener(type, listener),
  };
  return {
    encoder,
    connect: (h: ChunkListener) => {
      onChunk = h;
    },
  };
}

function wrapAudioEncoder(config: AudioEncoderConfig, onFatalError: (err: unknown) => void) {
  let onChunk: ChunkListener | null = null;
  let encoderErr: unknown = null;
  const raw = new AudioEncoder({
    output: (chunk, metadata) => {
      if (onChunk !== null) {
        void onChunk(chunk, metadata as Record<string, unknown> | undefined);
      }
    },
    error: (err) => {
      encoderErr = err;
      onFatalError(err);
    },
  });
  try {
    raw.configure(config);
  } catch (err) {
    if (raw.state !== "closed") raw.close();
    throw err;
  }
  const encoder: IAudioExportEncoder = {
    get encodeQueueSize() {
      return raw.encodeQueueSize;
    },
    encode(data) {
      if (encoderErr !== null) throw encoderErr;
      raw.encode(data as AudioData);
    },
    async flush() {
      await raw.flush();
      if (encoderErr !== null) throw encoderErr;
    },
    close() {
      if (raw.state !== "closed") raw.close();
    },
    addEventListener: (type, listener) => raw.addEventListener(type, listener),
    removeEventListener: (type, listener) => raw.removeEventListener(type, listener),
  };
  return {
    encoder,
    connect: (h: ChunkListener) => {
      onChunk = h;
    },
  };
}

function createPlanarAudioData(
  left: Float32Array,
  right: Float32Array,
  timestampUs: number,
  sampleRateHz: number,
): IExportAudioData {
  const frames = left.length;
  const planar = new Float32Array(frames * 2);
  planar.set(left, 0);
  planar.set(right, frames);
  return new AudioData({
    format: "f32-planar",
    sampleRate: sampleRateHz,
    numberOfFrames: frames,
    numberOfChannels: 2,
    timestamp: timestampUs,
    data: planar,
  });
}

function configurePair(
  videoConfig: VideoEncoderConfig,
  audioCodec: string | null,
  sampleRateHz: number,
  audioBitrateBps: number,
  onFatalError: (err: unknown) => void,
) {
  const video = wrapVideoEncoder(videoConfig, onFatalError);
  if (audioCodec === null) return { video, audio: null };
  try {
    const audio = wrapAudioEncoder(
      {
        codec: audioCodec,
        sampleRate: sampleRateHz,
        numberOfChannels: 2,
        bitrate: audioBitrateBps,
      },
      onFatalError,
    );
    return { video, audio };
  } catch (err) {
    video.encoder.close();
    throw err;
  }
}

/** Creates the production WebCodecs + Mediabunny `Output` hardware export backend. */
export function createMediabunnyExportBackend(): IExportBackend {
  return {
    async createOutputAndEncoders(params) {
      const videoConfig = await resolveVideoEncodeConfig({
        pipeline: params.pipeline,
        widthPx: params.widthPx,
        heightPx: params.heightPx,
        fps: params.fps,
        videoBitrateBps: params.videoBitrateBps,
        videoCodecOverride: params.videoCodecOverride,
      });
      const defaultAudio =
        params.pipeline === "webcodecs-mp4" ? DEFAULT_AAC_CODEC : DEFAULT_OPUS_CODEC;
      const audioCodec = params.hasAudio ? (params.audioCodecOverride ?? defaultAudio) : null;
      const { video, audio } = configurePair(
        videoConfig,
        audioCodec,
        params.sampleRateHz,
        params.audioBitrateBps,
        params.onFatalError,
      );
      // Acquire StreamTarget writer strictly after encoder configuration succeeds so no lock leaks.
      let mux: ReturnType<typeof createMediabunnyMux>;
      try {
        mux = createMediabunnyMux({
          pipeline: params.pipeline,
          hasAudio: params.hasAudio,
          exportStream: params.exportStream,
        });
      } catch (err) {
        audio?.encoder.close();
        video.encoder.close();
        throw err;
      }
      return {
        containerExt: mux.containerExt,
        videoCodec: videoConfig.codec,
        audioCodec,
        videoEncoder: video.encoder,
        audioEncoder: audio?.encoder ?? null,
        output: mux.output,
        connectOnVideoChunk: video.connect,
        connectOnAudioChunk: audio?.connect ?? (() => undefined),
        createAudioData: createPlanarAudioData,
      };
    },
  };
}
