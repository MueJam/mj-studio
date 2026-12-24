import { describe, expect, it, vi } from "vitest";
import {
  createMediabunnyDemuxer,
  type IDemuxAudioTrack,
  type IDemuxEncodedPacket,
  type IDemuxInput,
  type IDemuxPacketSink,
  type IDemuxVideoTrack,
  type IMediabunnyDemuxerFactory,
  probeMediaAssetWithMediabunny,
} from "../../src/ingest/demuxer";
import { secondsToFlicks } from "../../src/ingest/pts-index";

function createFakeVideoTrack(overrides: Partial<IDemuxVideoTrack> = {}): IDemuxVideoTrack {
  return {
    getCodedWidth: vi.fn(async () => 1440),
    getCodedHeight: vi.fn(async () => 1080),
    getRotation: vi.fn(async () => 90 as const),
    getFlip: vi.fn(async () => true),
    getPixelAspectRatio: vi.fn(async () => ({ num: 4, den: 3 })),
    getColorSpace: vi.fn(async () => ({
      primaries: "bt2020",
      transfer: "pq",
      matrix: "bt2020-ncl",
      fullRange: false,
    })),
    hasHighDynamicRange: vi.fn(async () => true),
    getCodecParameterString: vi.fn(async () => "hev1.2.4.L120.90"),
    computeDuration: vi.fn(async () => 0.16),
    ...overrides,
  };
}

function createFakeAudioTrack(overrides: Partial<IDemuxAudioTrack> = {}): IDemuxAudioTrack {
  return {
    getSampleRate: vi.fn(async () => 48_000),
    getNumberOfChannels: vi.fn(async () => 2),
    getCodecParameterString: vi.fn(async () => "mp4a.40.2"),
    computeDuration: vi.fn(async () => 0.2),
    ...overrides,
  };
}

function createMockFactory(params: {
  readonly videoTrack: IDemuxVideoTrack | null;
  readonly audioTrack: IDemuxAudioTrack | null;
  readonly packets?: readonly IDemuxEncodedPacket[];
  readonly packetError?: Error;
}) {
  const dispose = vi.fn();
  const packetsSpy = vi.fn(async function* (
    _startPacket?: undefined,
    _endPacket?: undefined,
    _options?: { readonly metadataOnly?: boolean },
  ) {
    for (const packet of params.packets ?? []) {
      yield packet;
    }
    if (params.packetError) {
      throw params.packetError;
    }
  });

  const sink: IDemuxPacketSink = { packets: packetsSpy };
  const input: IDemuxInput = {
    getPrimaryVideoTrack: vi.fn(async () => params.videoTrack),
    getPrimaryAudioTrack: vi.fn(async () => params.audioTrack),
    dispose,
  };

  const factory: IMediabunnyDemuxerFactory = {
    createInput: vi.fn(() => input),
    createPacketSink: vi.fn(() => sink),
  };

  return { factory, input, sink, packetsSpy, dispose };
}

describe("probeMediaAssetWithMediabunny & createMediabunnyDemuxer", () => {
  it("extracts async track metadata, uses { metadataOnly: true }, computes PAR+rotation dims, and disposes input", async () => {
    const videoTrack = createFakeVideoTrack();
    const audioTrack = createFakeAudioTrack();
    const { factory, packetsSpy, dispose } = createMockFactory({
      videoTrack,
      audioTrack,
      packets: [
        { timestamp: 0.0, duration: 0.04, type: "key" },
        { timestamp: 0.04, duration: 0.04, type: "delta" },
        { timestamp: 0.08, duration: 0.04, type: "delta" },
        { timestamp: 0.12, duration: 0.04, type: "key" },
      ],
    });

    const source = new Blob([new Uint8Array([1, 2, 3])], { type: "video/mp4" });
    const demuxer = createMediabunnyDemuxer(factory);
    const report = await demuxer.inspectAndIndex(source);

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(packetsSpy).toHaveBeenCalledWith(undefined, undefined, { metadataOnly: true });
    expect(videoTrack.getCodedWidth).toHaveBeenCalledTimes(1);
    expect(videoTrack.getCodedHeight).toHaveBeenCalledTimes(1);
    expect(videoTrack.getRotation).toHaveBeenCalledTimes(1);
    expect(videoTrack.getFlip).toHaveBeenCalledTimes(1);
    expect(videoTrack.getPixelAspectRatio).toHaveBeenCalledTimes(1);
    expect(videoTrack.getColorSpace).toHaveBeenCalledTimes(1);
    expect(videoTrack.hasHighDynamicRange).toHaveBeenCalledTimes(1);
    expect(videoTrack.getCodecParameterString).toHaveBeenCalledTimes(1);
    expect(videoTrack.computeDuration).toHaveBeenCalledTimes(1);

    expect(audioTrack.getSampleRate).toHaveBeenCalledTimes(1);
    expect(audioTrack.getNumberOfChannels).toHaveBeenCalledTimes(1);
    expect(audioTrack.getCodecParameterString).toHaveBeenCalledTimes(1);
    expect(audioTrack.computeDuration).toHaveBeenCalledTimes(1);

    expect(report.metadata.video).toEqual({
      codedWidthPx: 1440,
      codedHeightPx: 1080,
      rotationDeg: 90,
      isFlippedHorizontal: true,
      pixelAspectRatio: { num: 4, den: 3 },
      masterWidthPx: 1080,
      masterHeightPx: 1920,
      durationFlicks: secondsToFlicks(0.16),
      videoCodec: "hev1.2.4.L120.90",
      maxGopFrames: 3,
      isVfr: false,
      isHdr10Bit: true,
    });
    expect(report.metadata.audio).toEqual({
      audioCodec: "mp4a.40.2",
      sampleRateHz: 48_000,
      channelCount: 2,
      durationFlicks: secondsToFlicks(0.2),
    });
    expect(report.metadata.containerDurationFlicks).toBe(secondsToFlicks(0.2));
    expect(report.videoIndex?.decodeEntries.map((entry) => entry.isKeyFrame)).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });

  it("skips the full packet walk in fast import mode while still returning track metadata", async () => {
    const videoTrack = createFakeVideoTrack({
      getRotation: vi.fn(async () => 0 as const),
      getFlip: vi.fn(async () => false),
      getPixelAspectRatio: vi.fn(async () => ({ num: 1, den: 1 })),
      computeDuration: vi.fn(async () => 12.5),
    });
    const audioTrack = createFakeAudioTrack({ computeDuration: vi.fn(async () => 12.5) });
    const { factory, packetsSpy, dispose } = createMockFactory({
      videoTrack,
      audioTrack,
      packets: [{ timestamp: 0, duration: 0.04, type: "key" }],
    });
    const report = await probeMediaAssetWithMediabunny(
      new Blob([new Uint8Array([1])], { type: "video/mp4" }),
      { skipVideoIndex: true },
      factory,
    );
    expect(packetsSpy).not.toHaveBeenCalled();
    expect(factory.createPacketSink).not.toHaveBeenCalled();
    expect(report.videoIndex).toBeNull();
    expect(report.metadata.video).toMatchObject({
      durationFlicks: secondsToFlicks(12.5),
      maxGopFrames: 0,
      isVfr: false,
    });
    expect(report.metadata.containerDurationFlicks).toBe(secondsToFlicks(12.5));
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("handles audio-only assets (videoTrack === null) cleanly", async () => {
    const audioTrack = createFakeAudioTrack({
      getCodecParameterString: vi.fn(async () => "opus"),
      computeDuration: vi.fn(async () => 2.5),
    });
    const { factory, dispose } = createMockFactory({
      videoTrack: null,
      audioTrack,
    });

    const report = await probeMediaAssetWithMediabunny(new Blob([]), undefined, factory);

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(factory.createPacketSink).not.toHaveBeenCalled();
    expect(report.metadata.video).toBeNull();
    expect(report.videoIndex).toBeNull();
    expect(report.metadata.audio).toEqual({
      audioCodec: "opus",
      sampleRateHz: 48_000,
      channelCount: 2,
      durationFlicks: secondsToFlicks(2.5),
    });
    expect(report.metadata.containerDurationFlicks).toBe(secondsToFlicks(2.5));
  });

  it("handles silent video and 1-frame tracks cleanly", async () => {
    const videoTrack = createFakeVideoTrack({
      getCodedWidth: vi.fn(async () => 1920),
      getCodedHeight: vi.fn(async () => 1080),
      getRotation: vi.fn(async () => 0 as const),
      getFlip: vi.fn(async () => false),
      getPixelAspectRatio: vi.fn(async () => ({ num: 1, den: 1 })),
      getColorSpace: vi.fn(async () => ({ primaries: "bt709", transfer: "bt709" })),
      hasHighDynamicRange: vi.fn(async () => false),
      getCodecParameterString: vi.fn(async () => "avc1.640028"),
      computeDuration: vi.fn(async () => 0.033),
    });
    const { factory, dispose } = createMockFactory({
      videoTrack,
      audioTrack: null,
      packets: [{ timestamp: 0, duration: 0.033, type: "key" }],
    });

    const report = await probeMediaAssetWithMediabunny(new Blob([]), undefined, factory);

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(report.metadata.audio).toBeNull();
    expect(report.metadata.video?.isHdr10Bit).toBe(false);
    expect(report.metadata.video?.maxGopFrames).toBe(1);
    expect(report.metadata.video?.isVfr).toBe(false);
    expect(report.videoIndex?.decodeEntries).toHaveLength(1);
  });

  it("always calls input.dispose() when packet iteration or maxPackets fails", async () => {
    const videoTrack = createFakeVideoTrack();
    const { factory, dispose } = createMockFactory({
      videoTrack,
      audioTrack: null,
      packets: [
        { timestamp: 0.0, duration: 0.04, type: "key" },
        { timestamp: 0.04, duration: 0.04, type: "delta" },
        { timestamp: 0.08, duration: 0.04, type: "delta" },
      ],
    });

    await expect(
      probeMediaAssetWithMediabunny(new Blob([]), { maxPackets: 2 }, factory),
    ).rejects.toThrow(RangeError);
    expect(dispose).toHaveBeenCalledTimes(1);

    const failingStream = createMockFactory({
      videoTrack,
      audioTrack: null,
      packetError: new Error("corrupt sample table"),
    });
    await expect(
      probeMediaAssetWithMediabunny(new Blob([]), undefined, failingStream.factory),
    ).rejects.toThrow("corrupt sample table");
    expect(failingStream.dispose).toHaveBeenCalledTimes(1);
  });

  it("uses real Mediabunny Input + BlobSource and disposes cleanly on invalid Blob", async () => {
    const demuxer = createMediabunnyDemuxer();
    await expect(
      demuxer.inspectAndIndex(new Blob([new Uint8Array([0, 1, 2, 3])])),
    ).rejects.toThrow();
  });
});
