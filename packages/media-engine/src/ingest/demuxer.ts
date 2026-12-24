import {
  ALL_FORMATS,
  BlobSource,
  EncodedPacketSink,
  Input,
  type InputVideoTrack,
} from "mediabunny";
import {
  buildVfrSampleIndex,
  computeMasterDisplayDimensions,
  DEFAULT_MAX_INDEX_PACKETS,
  normalizeRotationDeg,
  secondsToFlicks,
} from "./pts-index";
import type {
  DemuxedAssetReport,
  DemuxOptions,
  IMediaDemuxer,
  IngestAudioMetadata,
  IngestVideoMetadata,
  RationalFraction,
  RawPacketDescriptor,
  VfrSampleIndex,
} from "./types";

/** Structural subset of Mediabunny `EncodedPacket` consumed during metadata-only demux. */
export interface IDemuxEncodedPacket {
  readonly timestamp: number;
  readonly duration: number;
  readonly type: "key" | "delta";
}

/** Structural subset of Mediabunny `EncodedPacketSink`. */
export interface IDemuxPacketSink {
  packets(
    startPacket?: undefined,
    endPacket?: undefined,
    options?: { readonly metadataOnly?: boolean },
  ): AsyncIterable<IDemuxEncodedPacket>;
}

/** Structural async-only subset of Mediabunny `InputVideoTrack`. */
export interface IDemuxVideoTrack {
  getCodedWidth(): Promise<number>;
  getCodedHeight(): Promise<number>;
  getRotation(): Promise<number>;
  getFlip(): Promise<boolean>;
  getPixelAspectRatio(): Promise<{ readonly num: number; readonly den: number }>;
  getColorSpace(): Promise<{ readonly transfer?: string | null | undefined }>;
  hasHighDynamicRange(): Promise<boolean>;
  getCodecParameterString(): Promise<string | null>;
  computeDuration(): Promise<number>;
}

/** Structural async-only subset of Mediabunny `InputAudioTrack`. */
export interface IDemuxAudioTrack {
  getSampleRate(): Promise<number>;
  getNumberOfChannels(): Promise<number>;
  getCodecParameterString(): Promise<string | null>;
  computeDuration(): Promise<number>;
}

/** Structural subset of Mediabunny `Input` disposed unconditionally via `try/finally`. */
export interface IDemuxInput {
  getPrimaryVideoTrack(): Promise<IDemuxVideoTrack | null>;
  getPrimaryAudioTrack(): Promise<IDemuxAudioTrack | null>;
  dispose(): void;
}

/** Optional injection factory enabling clean unit testing of Mediabunny disposal and getters. */
export interface IMediabunnyDemuxerFactory {
  createInput(source: Blob): IDemuxInput;
  createPacketSink(videoTrack: IDemuxVideoTrack): IDemuxPacketSink;
}

const DEFAULT_PAR: RationalFraction = { num: 1, den: 1 };

function createDefaultMediabunnyFactory(): IMediabunnyDemuxerFactory {
  return {
    createInput(source: Blob): IDemuxInput {
      return new Input({
        formats: ALL_FORMATS,
        source: new BlobSource(source),
      });
    },
    createPacketSink(videoTrack: IDemuxVideoTrack): IDemuxPacketSink {
      return new EncodedPacketSink(videoTrack as InputVideoTrack);
    },
  };
}

function resolveMaxPackets(rawMaxPackets: number | undefined): number {
  const maxPackets = rawMaxPackets ?? DEFAULT_MAX_INDEX_PACKETS;
  if (!Number.isInteger(maxPackets) || maxPackets <= 0) {
    throw new RangeError(`maxPackets must be a positive integer, received ${String(maxPackets)}`);
  }
  return maxPackets;
}

function normalizePar(rawPar: { readonly num: number; readonly den: number }): RationalFraction {
  if (
    Number.isFinite(rawPar.num) &&
    Number.isFinite(rawPar.den) &&
    rawPar.num > 0 &&
    rawPar.den > 0
  ) {
    return { num: rawPar.num, den: rawPar.den };
  }
  return DEFAULT_PAR;
}

async function collectVideoIndex(
  sink: IDemuxPacketSink,
  maxPackets: number,
): Promise<VfrSampleIndex> {
  const rawPackets: RawPacketDescriptor[] = [];
  for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) {
    if (rawPackets.length >= maxPackets) {
      throw new RangeError(`Video packet count exceeds bounded maxPackets (${maxPackets})`);
    }
    rawPackets.push({
      timestampSec: packet.timestamp,
      durationSec: packet.duration,
      isKeyFrame: packet.type === "key",
    });
  }
  return buildVfrSampleIndex(rawPackets, maxPackets);
}

interface VideoIndexStats {
  readonly maxGopFrames: number;
  readonly isVfr: boolean;
}

async function extractVideoMetadata(
  videoTrack: IDemuxVideoTrack,
  videoIndex: VideoIndexStats,
): Promise<IngestVideoMetadata> {
  const [
    codedWidthPx,
    codedHeightPx,
    rawRotationDeg,
    isFlippedHorizontal,
    rawPar,
    colorSpace,
    hasHdr,
    videoCodec,
    durationSec,
  ] = await Promise.all([
    videoTrack.getCodedWidth(),
    videoTrack.getCodedHeight(),
    videoTrack.getRotation(),
    videoTrack.getFlip(),
    videoTrack.getPixelAspectRatio(),
    videoTrack.getColorSpace(),
    videoTrack.hasHighDynamicRange(),
    videoTrack.getCodecParameterString(),
    videoTrack.computeDuration(),
  ]);

  const rotationDeg = normalizeRotationDeg(rawRotationDeg);
  const pixelAspectRatio = normalizePar(rawPar);
  const { masterWidthPx, masterHeightPx } = computeMasterDisplayDimensions(
    codedWidthPx,
    codedHeightPx,
    rotationDeg,
    pixelAspectRatio,
  );
  const isHdr10Bit = hasHdr || colorSpace.transfer === "pq" || colorSpace.transfer === "hlg";

  return {
    codedWidthPx,
    codedHeightPx,
    rotationDeg,
    isFlippedHorizontal: Boolean(isFlippedHorizontal),
    pixelAspectRatio,
    masterWidthPx,
    masterHeightPx,
    durationFlicks: secondsToFlicks(Math.max(0, durationSec)),
    videoCodec,
    maxGopFrames: videoIndex.maxGopFrames,
    isVfr: videoIndex.isVfr,
    isHdr10Bit,
  };
}

async function extractAudioMetadata(audioTrack: IDemuxAudioTrack): Promise<IngestAudioMetadata> {
  const [sampleRateHz, channelCount, audioCodec, durationSec] = await Promise.all([
    audioTrack.getSampleRate(),
    audioTrack.getNumberOfChannels(),
    audioTrack.getCodecParameterString(),
    audioTrack.computeDuration(),
  ]);

  return {
    audioCodec,
    sampleRateHz,
    channelCount,
    durationFlicks: secondsToFlicks(Math.max(0, durationSec)),
  };
}

/**
 * Probes container metadata and builds a metadata-only VFR PTS index via Mediabunny,
 * unconditionally disposing the `Input` handle in `try/finally`.
 */
export async function probeMediaAssetWithMediabunny(
  source: Blob,
  options?: DemuxOptions,
  factory: IMediabunnyDemuxerFactory = createDefaultMediabunnyFactory(),
): Promise<DemuxedAssetReport> {
  const maxPackets = resolveMaxPackets(options?.maxPackets);
  const input = factory.createInput(source);

  try {
    const [videoTrack, audioTrack] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
    ]);

    let videoIndex: VfrSampleIndex | null = null;
    let videoMeta: IngestVideoMetadata | null = null;
    if (videoTrack !== null) {
      if (options?.skipVideoIndex === true) {
        videoMeta = await extractVideoMetadata(videoTrack, { maxGopFrames: 0, isVfr: false });
      } else {
        const sink = factory.createPacketSink(videoTrack);
        videoIndex = await collectVideoIndex(sink, maxPackets);
        videoMeta = await extractVideoMetadata(videoTrack, videoIndex);
      }
    }

    const audioMeta = audioTrack !== null ? await extractAudioMetadata(audioTrack) : null;
    const containerDurationFlicks = Math.max(
      videoMeta?.durationFlicks ?? 0,
      audioMeta?.durationFlicks ?? 0,
    );

    return {
      metadata: {
        video: videoMeta,
        audio: audioMeta,
        containerDurationFlicks,
      },
      videoIndex,
    };
  } finally {
    input.dispose();
  }
}

/** Creates an `IMediaDemuxer` backed by Mediabunny (`ALL_FORMATS`, `BlobSource`, `EncodedPacketSink`). */
export function createMediabunnyDemuxer(factory?: IMediabunnyDemuxerFactory): IMediaDemuxer {
  return {
    inspectAndIndex(source: Blob, options?: DemuxOptions): Promise<DemuxedAssetReport> {
      return probeMediaAssetWithMediabunny(source, options, factory);
    },
  };
}
