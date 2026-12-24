import type { ProxyIngestMode } from "../capabilities/types";

/** Positive integer rational fraction representing Pixel Aspect Ratio (PAR). */
export interface RationalFraction {
  readonly num: number;
  readonly den: number;
}

/** Orthogonal clockwise container display rotation in degrees (`tkhd`). */
export type OrthogonalRotationDeg = 0 | 90 | 180 | 270;

/** Normalized video track metadata extracted via Mediabunny async getters. */
export interface IngestVideoMetadata {
  readonly codedWidthPx: number;
  readonly codedHeightPx: number;
  readonly rotationDeg: OrthogonalRotationDeg;
  readonly isFlippedHorizontal: boolean;
  readonly pixelAspectRatio: RationalFraction;
  readonly masterWidthPx: number;
  readonly masterHeightPx: number;
  readonly durationFlicks: number;
  readonly videoCodec: string | null;
  readonly maxGopFrames: number;
  readonly isVfr: boolean;
  readonly isHdr10Bit: boolean;
}

/** Normalized audio track metadata extracted via Mediabunny async getters. */
export interface IngestAudioMetadata {
  readonly audioCodec: string | null;
  readonly sampleRateHz: number;
  readonly channelCount: number;
  readonly durationFlicks: number;
}

/** Combined container metadata cleanly supporting audio-only or silent video assets. */
export interface IngestMediaMetadata {
  readonly video: IngestVideoMetadata | null;
  readonly audio: IngestAudioMetadata | null;
  readonly containerDurationFlicks: number;
}

/** Raw packet timing descriptor yielded in decode order during metadata-only demux. */
export interface RawPacketDescriptor {
  readonly timestampSec: number;
  readonly durationSec: number;
  readonly isKeyFrame: boolean;
}

/** Canonical VFR packet entry preserving decode-order GOP ancestry and signed pre-roll flags. */
export interface VfrPacketEntry {
  readonly ptsFlicks: number;
  readonly durationFlicks: number;
  readonly endFlicks: number;
  readonly decodeIndex: number;
  readonly keyframeDecodeIndex: number;
  readonly isKeyFrame: boolean;
  readonly isPreRoll: boolean;
}

/**
 * DOD VFR index storing one canonical `decodeEntries` array plus sorted
 * `presentationOrderIndices` (`Int32Array`) sorted by `(ptsFlicks, decodeIndex)`.
 */
export interface VfrSampleIndex {
  readonly decodeEntries: readonly VfrPacketEntry[];
  readonly presentationOrderIndices: Int32Array;
  readonly totalDurationFlicks: number;
  readonly maxGopFrames: number;
  readonly isVfr: boolean;
}

/** Result of an O(log N) PTS binary search and decode-order IDR keyframe lookup. */
export interface VfrLookupResult {
  readonly entry: VfrPacketEntry;
  readonly presentationPosition: number;
  readonly keyframeEntry: VfrPacketEntry | null;
}

/** Complete demuxer output pairing container metadata with optional video VFR PTS index. */
export interface DemuxedAssetReport {
  readonly metadata: IngestMediaMetadata;
  readonly videoIndex: VfrSampleIndex | null;
}

/** Bounded options for Mediabunny metadata-only demuxing. */
export interface DemuxOptions {
  readonly maxPackets?: number;
  /**
   * Skip the full metadata-only packet walk when callers only need container/track metadata
   * (import UI). `maxGopFrames` stays 0 and `isVfr` stays false in that fast path.
   */
  readonly skipVideoIndex?: boolean;
}

/** Reasons why local 720p H.264 proxy generation was bypassed or aborted. */
export type ProxySkipReason = "not-needed" | "already-cached" | "encoder-unavailable" | "aborted";

/** Random-access chunk payload compatible with Mediabunny `StreamTargetChunk`. */
export interface ProxyStreamChunk {
  readonly type: "write";
  readonly data: Uint8Array;
  readonly position: number;
}

/**
 * Streaming OPFS proxy write session.
 * `commit()` runs after Mediabunny `output.finalize()` has already closed `writable`.
 * `abort()` must remain idempotent across open, locked, or already-closed streams.
 */
export interface IProxyWriteStream {
  readonly writable: WritableStream<ProxyStreamChunk>;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

/**
 * Dependency-inversion storage port implemented by Track A `@muejam/storage` (`IBlobStore`),
 * keeping `packages/storage` and `packages/media-engine` strictly acyclic.
 */
export interface IIngestBlobStore {
  hasProxy(assetSha256: string): Promise<boolean>;
  openProxyStream(assetSha256: string): Promise<IProxyWriteStream>;
  writePeaks(assetSha256: string, mjpkBytes: Uint8Array): Promise<void>;
}

/** Narrow demuxer contract for metadata extraction and VFR packet indexing. */
export interface IMediaDemuxer {
  inspectAndIndex(source: Blob, options?: DemuxOptions): Promise<DemuxedAssetReport>;
}

/** Tuning parameters for throttled short-GOP H.264 proxy generation (`REQ-MED-07`). */
export interface ProxyTranscodeConfig {
  readonly targetGopFrames?: number;
  readonly maxShortEdgePx?: number;
  readonly maxLongEdgePx?: number;
  readonly bitrateBps?: number;
  readonly encodeQueueLimit?: number;
  readonly maxFrames?: number;
}

/** Structural `VideoFrame` subset closed unconditionally in `try/finally`. */
export interface IDecodedVideoFrame {
  readonly timestamp: number;
  readonly duration?: number | null;
  readonly displayWidth: number;
  readonly displayHeight: number;
  close(): void;
}

/** Structural encoded H.264 chunk forwarded to Mediabunny packet muxing. */
export interface IEncodedVideoChunkPacket {
  readonly byteLength: number;
  readonly timestamp: number;
  readonly duration: number | null;
  readonly type: "key" | "delta";
  copyTo(destination: Uint8Array): void;
}

/** Structural `VideoEncoder` interface enforcing `encodeQueueSize` backpressure. */
export interface IVideoProxyEncoder {
  readonly encodeQueueSize: number;
  encode(frame: IDecodedVideoFrame, options?: { readonly keyFrame?: boolean }): void;
  flush(): Promise<void>;
  close(): void;
  addEventListener(type: "dequeue", listener: () => void): void;
  removeEventListener(type: "dequeue", listener: () => void): void;
}

/** Structural Mediabunny `Output` muxer wrapper enforcing `cancel()` prior to stream `abort()`. */
export interface IProxyMuxOutput {
  start(): Promise<void>;
  addEncodedVideoPacket(
    chunk: IEncodedVideoChunkPacket,
    metadata?: Record<string, unknown>,
  ): Promise<void>;
  finalize(): Promise<void>;
  cancel(): Promise<void>;
}

/** Factory contract creating per-job video frames, encoder, and `StreamTarget` mux output. */
export interface IProxyTranscodeBackend {
  openDecodedFrames(
    source: Blob,
    targetWidthPx: number,
    targetHeightPx: number,
    metadata: IngestVideoMetadata,
    signal?: AbortSignal,
  ): AsyncIterable<IDecodedVideoFrame>;
  createOutputAndEncoder(params: {
    readonly widthPx: number;
    readonly heightPx: number;
    readonly bitrateBps: number;
    readonly proxyStream: IProxyWriteStream;
  }): {
    readonly encoder: IVideoProxyEncoder;
    readonly output: IProxyMuxOutput;
    connectOnEncodedChunk(
      onChunk: (
        chunk: IEncodedVideoChunkPacket,
        metadata?: Record<string, unknown>,
      ) => Promise<void>,
    ): void;
  };
}

/** Result of background proxy generation (`video-only`, `rotation -> flip` baked upright to 0 deg). */
export type ProxyTranscodeResult =
  | {
      readonly status: "written";
      readonly byteLength: number;
      readonly frameCount: number;
      readonly widthPx: number;
      readonly heightPx: number;
      readonly gopFrames: number;
      readonly proxyRotationDeg: 0;
    }
  | {
      readonly status: "skipped";
      readonly reason: ProxySkipReason;
    };

/** Parameters for `generateShortGopProxy()`. */
export interface GenerateProxyParams {
  readonly assetSha256: string;
  readonly source: Blob;
  readonly metadata: IngestVideoMetadata | null;
  readonly proxyIngest: ProxyIngestMode;
  readonly blobStore: IIngestBlobStore;
  readonly backend: IProxyTranscodeBackend;
  readonly config?: ProxyTranscodeConfig;
  readonly signal?: AbortSignal;
  readonly yieldEventLoop?: () => Promise<void>;
}

/** Structural `AudioData` view enforcing explicit `f32-planar` extraction and `close()`. */
export interface AudioChunkSampleView {
  readonly numberOfChannels: number;
  readonly numberOfFrames: number;
  readonly sampleRate: number;
  copyTo(
    destination: Float32Array,
    options: { readonly planeIndex: number; readonly format: "f32-planar" },
  ): void;
  close(): void;
}

/** Streaming audio chunk provider closing every chunk in `try/finally` without whole-file PCM. */
export interface IAudioChunkSource {
  openAudioChunks(source: Blob, signal?: AbortSignal): AsyncIterable<AudioChunkSampleView>;
}

/**
 * `MJPK` v1 32-byte aligned header describing mono-merged (`max |sample|` across channels)
 * waveform peak mipmaps:
 * `0:magic("MJPK")`, `4:version(1)`, `8:baseBlockSamples`, `12:sampleRateHz`,
 * `16:sourceChannelCount`, `20:levelCount`, `24:totalSamples(u64)`, `32:levelBlockCounts(u32[])`.
 */
export interface PeakMipmapHeader {
  readonly baseBlockSamples: number;
  readonly sampleRateHz: number;
  readonly sourceChannelCount: number;
  readonly levelCount: number;
  readonly totalSamples: number;
  readonly levelBlockCounts: readonly number[];
}

/** Complete mono-merged multi-level waveform peak pyramid. */
export interface PeakMipmapPyramid {
  readonly header: PeakMipmapHeader;
  readonly levels: readonly Float32Array[];
}

/** Discriminated result of streaming peak mipmap persistence. */
export type PeakMipmapWriteResult =
  | {
      readonly status: "written";
      readonly byteLength: number;
      readonly levelCount: number;
      readonly totalSamples: number;
    }
  | {
      readonly status: "skipped";
      readonly reason: "no-audio-track" | "empty-audio" | "deferred";
    };

/** Combined result returned by `ingestMediaAsset()`. */
export interface IngestMediaAssetResult {
  readonly demux: DemuxedAssetReport;
  readonly proxy: ProxyTranscodeResult;
  readonly peaks: PeakMipmapWriteResult;
}
