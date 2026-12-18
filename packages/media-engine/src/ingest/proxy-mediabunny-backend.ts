import {
  ALL_FORMATS,
  BlobSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Input,
  type InputVideoTrack,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
  type VideoSample,
  VideoSampleSink,
} from "mediabunny";
import type {
  IEncodedVideoChunkPacket,
  IngestVideoMetadata,
  IProxyMuxOutput,
  IProxyTranscodeBackend,
  IProxyWriteStream,
  IVideoProxyEncoder,
} from "./types";

const STREAM_CHUNK_SIZE_BYTES = 2 * 1024 * 1024;
const MICROSECONDS_PER_SECOND = 1_000_000;
const DEFAULT_H264_PROXY_CODEC = "avc1.4d001f";
const DEFAULT_PROXY_FRAMERATE_FPS = 30;

type ChunkListener = (
  chunk: IEncodedVideoChunkPacket,
  meta?: Record<string, unknown>,
) => Promise<void>;

function createBackendAbortError(): Error {
  return typeof DOMException === "function"
    ? new DOMException("Proxy transcode aborted", "AbortError")
    : Object.assign(new Error("Proxy transcode aborted"), { name: "AbortError" });
}

async function bakeSampleToVideoFrame(
  sample: VideoSample,
  targetWidthPx: number,
  targetHeightPx: number,
  metadata: IngestVideoMetadata,
): Promise<VideoFrame> {
  sample.setRotation(metadata.rotationDeg);
  sample.setFlip(metadata.isFlippedHorizontal);
  const uprightSample = await sample.transform({
    width: targetWidthPx,
    height: targetHeightPx,
    fit: "fill",
    alpha: "discard",
  });
  try {
    return uprightSample.toVideoFrame();
  } finally {
    if (uprightSample !== sample) uprightSample.close();
  }
}

async function* decodeTrackFrames(
  videoTrack: InputVideoTrack,
  targetWidthPx: number,
  targetHeightPx: number,
  metadata: IngestVideoMetadata,
  signal?: AbortSignal,
): AsyncIterable<VideoFrame> {
  const sink = new VideoSampleSink(videoTrack);
  for await (const sample of sink.samples()) {
    try {
      if (signal?.aborted) throw createBackendAbortError();
      yield await bakeSampleToVideoFrame(sample, targetWidthPx, targetHeightPx, metadata);
    } finally {
      sample.close();
    }
  }
}

function createMediabunnyMuxOutput(proxyStream: IProxyWriteStream): IProxyMuxOutput {
  const target = new StreamTarget(
    proxyStream.writable as unknown as WritableStream<StreamTargetChunk>,
    { chunked: true, chunkSize: STREAM_CHUNK_SIZE_BYTES },
  );
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  const videoSource = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(videoSource, { rotation: 0, flip: false });

  return {
    start: () => output.start(),
    async addEncodedVideoPacket(chunk, metadata) {
      const packetBytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(packetBytes);
      const packet = new EncodedPacket(
        packetBytes,
        chunk.type,
        chunk.timestamp / MICROSECONDS_PER_SECOND,
        (chunk.duration ?? 0) / MICROSECONDS_PER_SECOND,
      );
      await videoSource.add(packet, metadata as Parameters<EncodedVideoPacketSource["add"]>[1]);
    },
    finalize: () => output.finalize(),
    cancel: () => output.cancel(),
  };
}

function createWebCodecsProxyEncoder(widthPx: number, heightPx: number, bitrateBps: number) {
  let onChunkHandler: ChunkListener | null = null;
  let encoderError: unknown = null;
  const rawEncoder = new VideoEncoder({
    output: (chunk, metadata) => {
      if (onChunkHandler !== null) {
        void onChunkHandler(chunk, metadata as Record<string, unknown> | undefined);
      }
    },
    error: (err) => {
      encoderError = err;
    },
  });
  rawEncoder.configure({
    codec: DEFAULT_H264_PROXY_CODEC,
    width: widthPx,
    height: heightPx,
    bitrate: bitrateBps,
    framerate: DEFAULT_PROXY_FRAMERATE_FPS,
    avc: { format: "avc" },
  });

  const encoder: IVideoProxyEncoder = {
    get encodeQueueSize() {
      return rawEncoder.encodeQueueSize;
    },
    encode(frame, options) {
      if (encoderError !== null) throw encoderError;
      rawEncoder.encode(frame as unknown as VideoFrame, options);
    },
    async flush() {
      await rawEncoder.flush();
      if (encoderError !== null) throw encoderError;
    },
    close() {
      if (rawEncoder.state !== "closed") rawEncoder.close();
    },
    addEventListener: (type, listener) => rawEncoder.addEventListener(type, listener),
    removeEventListener: (type, listener) => rawEncoder.removeEventListener(type, listener),
  };

  return {
    encoder,
    connectOnEncodedChunk: (onChunk: ChunkListener): void => {
      onChunkHandler = onChunk;
    },
  };
}

/** Creates the production browser WebCodecs + Mediabunny `Output` proxy backend. */
export function createMediabunnyProxyBackend(): IProxyTranscodeBackend {
  return {
    async *openDecodedFrames(source, targetWidthPx, targetHeightPx, metadata, signal) {
      if (signal?.aborted) throw createBackendAbortError();
      const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
      try {
        const videoTrack = await input.getPrimaryVideoTrack();
        if (videoTrack === null) return;
        yield* decodeTrackFrames(videoTrack, targetWidthPx, targetHeightPx, metadata, signal);
      } finally {
        input.dispose();
      }
    },
    createOutputAndEncoder({ widthPx, heightPx, bitrateBps, proxyStream }) {
      const output = createMediabunnyMuxOutput(proxyStream);
      const { encoder, connectOnEncodedChunk } = createWebCodecsProxyEncoder(
        widthPx,
        heightPx,
        bitrateBps,
      );
      return { encoder, output, connectOnEncodedChunk };
    },
  };
}
