import type { ProxyIngestMode } from "../capabilities/types";
import { createMediabunnyDemuxer } from "./demuxer";
import { writeAssetPeakMipmaps } from "./peak-mipmap";
import { createMediabunnyProxyBackend } from "./proxy-mediabunny-backend";
import { generateShortGopProxy } from "./proxy-transcoder";
import type {
  DemuxOptions,
  IAudioChunkSource,
  IIngestBlobStore,
  IMediaDemuxer,
  IngestMediaAssetResult,
  IProxyTranscodeBackend,
  ProxyTranscodeConfig,
} from "./types";

export {
  createMediabunnyDemuxer,
  type IDemuxAudioTrack,
  type IDemuxEncodedPacket,
  type IDemuxInput,
  type IDemuxPacketSink,
  type IDemuxVideoTrack,
  type IMediabunnyDemuxerFactory,
  probeMediaAssetWithMediabunny,
} from "./demuxer";
export {
  BASE_PEAK_BLOCK_SAMPLES,
  decodePeakMipmapBinary,
  type ExtractPeakMipmapsOptions,
  encodePeakMipmapBinary,
  extractChunkedPeakMipmaps,
  MAX_MIPMAP_LEVELS,
  MJPK_HEADER_BYTES,
  MJPK_MAGIC,
  type WriteAssetPeakMipmapsParams,
  writeAssetPeakMipmaps,
} from "./peak-mipmap";
export { createMediabunnyProxyBackend } from "./proxy-mediabunny-backend";
export {
  clampProxyGopFrames,
  computeProxyDimensionsPx,
  generateShortGopProxy,
  shouldGenerateProxy,
  waitForEncoderDequeue,
} from "./proxy-transcoder";
export {
  buildVfrSampleIndex,
  computeMasterDisplayDimensions,
  DEFAULT_MAX_INDEX_PACKETS,
  FLICKS_PER_SECOND,
  lookupSampleAtFlicks,
  normalizeRotationDeg,
  rationalToFlicks,
  secondsToFlicks,
  VFR_MIN_DURATION_DELTA_FLICKS,
  VFR_RELATIVE_JITTER_THRESHOLD,
} from "./pts-index";
export type {
  AudioChunkSampleView,
  DemuxedAssetReport,
  DemuxOptions,
  GenerateProxyParams,
  IAudioChunkSource,
  IDecodedVideoFrame,
  IEncodedVideoChunkPacket,
  IIngestBlobStore,
  IMediaDemuxer,
  IngestAudioMetadata,
  IngestMediaAssetResult,
  IngestMediaMetadata,
  IngestVideoMetadata,
  IProxyMuxOutput,
  IProxyTranscodeBackend,
  IProxyWriteStream,
  IVideoProxyEncoder,
  OrthogonalRotationDeg,
  PeakMipmapHeader,
  PeakMipmapPyramid,
  PeakMipmapWriteResult,
  ProxySkipReason,
  ProxyStreamChunk,
  ProxyTranscodeConfig,
  ProxyTranscodeResult,
  RationalFraction,
  RawPacketDescriptor,
  VfrLookupResult,
  VfrPacketEntry,
  VfrSampleIndex,
} from "./types";

/** Options for end-to-end `ingestMediaAsset()` coordination. */
export interface IngestMediaAssetParams {
  readonly assetSha256: string;
  readonly source: Blob;
  readonly proxyIngest: ProxyIngestMode;
  readonly blobStore: IIngestBlobStore;
  readonly audioSource: IAudioChunkSource;
  readonly demuxer?: IMediaDemuxer;
  readonly proxyBackend?: IProxyTranscodeBackend;
  readonly demuxOptions?: DemuxOptions;
  readonly proxyConfig?: ProxyTranscodeConfig;
  readonly basePeakBlockSamples?: number;
  readonly maxPeakChunks?: number;
  readonly signal?: AbortSignal;
  readonly yieldEventLoop?: () => Promise<void>;
}

/**
 * Coordinates Mediabunny metadata-only demux & VFR indexing (`T-012`),
 * conditional short-GOP 720p proxy streaming, and chunked `AudioData`-safe peak mipmaps.
 */
export async function ingestMediaAsset(
  params: IngestMediaAssetParams,
): Promise<IngestMediaAssetResult> {
  const demuxer = params.demuxer ?? createMediabunnyDemuxer();
  const proxyBackend = params.proxyBackend ?? createMediabunnyProxyBackend();
  const demux = await demuxer.inspectAndIndex(params.source, params.demuxOptions);

  const [proxy, peaks] = await Promise.all([
    generateShortGopProxy({
      assetSha256: params.assetSha256,
      source: params.source,
      metadata: demux.metadata.video,
      proxyIngest: params.proxyIngest,
      blobStore: params.blobStore,
      backend: proxyBackend,
      config: params.proxyConfig,
      signal: params.signal,
      yieldEventLoop: params.yieldEventLoop,
    }),
    writeAssetPeakMipmaps({
      assetSha256: params.assetSha256,
      audioMetadata: demux.metadata.audio,
      source: params.source,
      audioSource: params.audioSource,
      blobStore: params.blobStore,
      baseBlockSamples: params.basePeakBlockSamples,
      maxChunks: params.maxPeakChunks,
      signal: params.signal,
    }),
  ]);

  return { demux, proxy, peaks };
}
