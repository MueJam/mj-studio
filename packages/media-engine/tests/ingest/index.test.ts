import { describe, expect, it, vi } from "vitest";
import { buildVfrSampleIndex, ingestMediaAsset } from "../../src/ingest";
import type {
  AudioChunkSampleView,
  DemuxedAssetReport,
  IAudioChunkSource,
  IDecodedVideoFrame,
  IEncodedVideoChunkPacket,
  IIngestBlobStore,
  IMediaDemuxer,
  IProxyMuxOutput,
  IProxyTranscodeBackend,
  IProxyWriteStream,
  IVideoProxyEncoder,
  ProxyStreamChunk,
} from "../../src/ingest/types";

function createInMemoryIngestStore(hasCachedProxy = false) {
  let committedProxy = false;
  let writtenPeaks: Uint8Array | null = null;
  const stream: IProxyWriteStream = {
    writable: new WritableStream<ProxyStreamChunk>(),
    async commit() {
      committedProxy = true;
    },
    async abort() {},
  };
  const blobStore: IIngestBlobStore = {
    async hasProxy() {
      return hasCachedProxy;
    },
    async openProxyStream() {
      return stream;
    },
    async writePeaks(_sha256, mjpkBytes) {
      writtenPeaks = mjpkBytes;
    },
  };
  return {
    blobStore,
    wasProxyCommitted: () => committedProxy,
    getWrittenPeaks: () => writtenPeaks,
  };
}

function createFakeAudioSource(sampleValue = 0.5): IAudioChunkSource {
  return {
    async *openAudioChunks() {
      const view: AudioChunkSampleView = {
        numberOfChannels: 2,
        numberOfFrames: 512,
        sampleRate: 48_000,
        copyTo(dest) {
          dest.fill(sampleValue);
        },
        close() {},
      };
      yield view;
    },
  };
}

function createFakeProxyBackend(): IProxyTranscodeBackend {
  let onChunkCb:
    | ((chunk: IEncodedVideoChunkPacket, metadata?: Record<string, unknown>) => Promise<void>)
    | null = null;

  const output: IProxyMuxOutput = {
    async start() {},
    async addEncodedVideoPacket() {},
    async finalize() {},
    async cancel() {},
  };
  const encoder: IVideoProxyEncoder = {
    encodeQueueSize: 0,
    encode() {
      void onChunkCb?.(
        {
          byteLength: 10,
          timestamp: 0,
          duration: 33_333,
          type: "key",
          copyTo(dest) {
            dest.fill(1);
          },
        },
        undefined,
      );
    },
    async flush() {},
    close() {},
    addEventListener() {},
    removeEventListener() {},
  };
  const frame: IDecodedVideoFrame = {
    timestamp: 0,
    duration: 33_333,
    displayWidth: 720,
    displayHeight: 1280,
    close() {},
  };

  return {
    async *openDecodedFrames() {
      yield frame;
    },
    createOutputAndEncoder() {
      return {
        encoder,
        output,
        connectOnEncodedChunk(cb) {
          onChunkCb = cb;
        },
      };
    },
  };
}

describe("ingestMediaAsset", () => {
  it("coordinates VFR demux, 4K portrait short-GOP proxy write, and MJPK peaks", async () => {
    const videoIndex = buildVfrSampleIndex([
      { timestampSec: 0, durationSec: 1 / 30, isKeyFrame: true },
    ]);
    const report: DemuxedAssetReport = {
      metadata: {
        video: {
          codedWidthPx: 2160,
          codedHeightPx: 3840,
          rotationDeg: 0,
          isFlippedHorizontal: false,
          pixelAspectRatio: { num: 1, den: 1 },
          masterWidthPx: 2160,
          masterHeightPx: 3840,
          durationFlicks: 23_520_000,
          videoCodec: "hevc",
          maxGopFrames: 120,
          isVfr: false,
          isHdr10Bit: false,
        },
        audio: {
          audioCodec: "mp4a.40.2",
          sampleRateHz: 48_000,
          channelCount: 2,
          durationFlicks: 23_520_000,
        },
        containerDurationFlicks: 23_520_000,
      },
      videoIndex,
    };
    const demuxer: IMediaDemuxer = {
      inspectAndIndex: vi.fn(async () => report),
    };
    const store = createInMemoryIngestStore(false);

    const result = await ingestMediaAsset({
      assetSha256: "asset-4k",
      source: new Blob([]),
      proxyIngest: "local-720p-h264",
      blobStore: store.blobStore,
      audioSource: createFakeAudioSource(0.75),
      demuxer,
      proxyBackend: createFakeProxyBackend(),
    });

    expect(result.proxy).toEqual({
      status: "written",
      byteLength: 10,
      frameCount: 1,
      widthPx: 720,
      heightPx: 1280,
      gopFrames: 24,
      proxyRotationDeg: 0,
    });
    expect(result.peaks.status).toBe("written");
    expect(store.wasProxyCommitted()).toBe(true);
    expect(store.getWrittenPeaks()?.byteLength).toBeGreaterThan(32);
  });

  it("handles audio-only assets and already-cached proxies cleanly", async () => {
    const audioOnlyDemuxer: IMediaDemuxer = {
      inspectAndIndex: vi.fn(async () => ({
        metadata: {
          video: null,
          audio: {
            audioCodec: "opus",
            sampleRateHz: 48_000,
            channelCount: 1,
            durationFlicks: 705_600_000,
          },
          containerDurationFlicks: 705_600_000,
        },
        videoIndex: null,
      })),
    };
    const store = createInMemoryIngestStore(true);

    const result = await ingestMediaAsset({
      assetSha256: "audio-only",
      source: new Blob([]),
      proxyIngest: "local-720p-h264",
      blobStore: store.blobStore,
      audioSource: createFakeAudioSource(0.25),
      demuxer: audioOnlyDemuxer,
      proxyBackend: createFakeProxyBackend(),
    });

    expect(result.proxy).toEqual({ status: "skipped", reason: "not-needed" });
    expect(result.peaks.status).toBe("written");
  });
});
