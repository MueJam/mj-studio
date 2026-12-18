import { describe, expect, it, vi } from "vitest";
import {
  BASE_PEAK_BLOCK_SAMPLES,
  decodePeakMipmapBinary,
  encodePeakMipmapBinary,
  extractChunkedPeakMipmaps,
  MAX_MIPMAP_LEVELS,
  MJPK_HEADER_BYTES,
  MJPK_MAGIC,
  writeAssetPeakMipmaps,
} from "../../src/ingest/peak-mipmap";
import type {
  AudioChunkSampleView,
  IAudioChunkSource,
  IngestAudioMetadata,
  PeakMipmapPyramid,
} from "../../src/ingest/types";

interface MockChunkHandle extends AudioChunkSampleView {
  readonly closeSpy: ReturnType<typeof vi.fn>;
  readonly copyToSpy: ReturnType<typeof vi.fn>;
}

function createMockChunk(
  channels: readonly Float32Array[],
  sampleRateHz = 48_000,
  options?: { overrideChannels?: number; overrideFrames?: number; throwOnCopyTo?: Error },
): MockChunkHandle {
  const numberOfChannels = options?.overrideChannels ?? channels.length;
  const numberOfFrames = options?.overrideFrames ?? channels[0]?.length ?? 0;
  const closeSpy = vi.fn();
  const copyToSpy = vi.fn(
    (
      destination: Float32Array,
      copyOptions: { readonly planeIndex: number; readonly format: "f32-planar" },
    ) => {
      if (options?.throwOnCopyTo !== undefined) {
        throw options.throwOnCopyTo;
      }
      const plane = channels[copyOptions.planeIndex];
      if (!plane) {
        throw new RangeError(`Missing channel plane ${copyOptions.planeIndex}`);
      }
      destination.set(plane);
    },
  );

  return {
    numberOfChannels,
    numberOfFrames,
    sampleRate: sampleRateHz,
    copyTo: copyToSpy,
    close: closeSpy,
    closeSpy,
    copyToSpy,
  };
}

async function* toAsyncStream(
  chunks: readonly AudioChunkSampleView[],
): AsyncIterable<AudioChunkSampleView> {
  for (const chunk of chunks) {
    yield chunk;
  }
}

function makeConstantPlane(frameCount: number, value: number): Float32Array {
  const plane = new Float32Array(frameCount);
  plane.fill(value);
  return plane;
}

describe("peak-mipmap", () => {
  it("exports canonical MJPK constants", () => {
    expect(BASE_PEAK_BLOCK_SAMPLES).toBe(256);
    expect(MAX_MIPMAP_LEVELS).toBe(8);
    expect(MJPK_MAGIC).toBe(0x4b504a4d);
    expect(MJPK_HEADER_BYTES).toBe(32);
  });

  it("returns null for empty streams and closes 0-channel or 0-frame chunks without copyTo", async () => {
    expect(await extractChunkedPeakMipmaps(toAsyncStream([]))).toBeNull();

    const zeroChannel = createMockChunk([], 48_000, { overrideChannels: 0, overrideFrames: 128 });
    const zeroFrame = createMockChunk([new Float32Array(0)], 48_000, {
      overrideChannels: 2,
      overrideFrames: 0,
    });

    const result = await extractChunkedPeakMipmaps(toAsyncStream([zeroChannel, zeroFrame]));
    expect(result).toBeNull();
    expect(zeroChannel.copyToSpy).not.toHaveBeenCalled();
    expect(zeroFrame.copyToSpy).not.toHaveBeenCalled();
    expect(zeroChannel.closeSpy).toHaveBeenCalledTimes(1);
    expect(zeroFrame.closeSpy).toHaveBeenCalledTimes(1);
  });

  it("passes f32-planar and reuses a single Float32Array scratch buffer across chunks", async () => {
    const chunkA = createMockChunk([makeConstantPlane(960, 0.25), makeConstantPlane(960, -0.5)]);
    const chunkB = createMockChunk([makeConstantPlane(512, 0.1), makeConstantPlane(512, 0.2)]);
    const chunkC = createMockChunk([makeConstantPlane(8192, 0.8), makeConstantPlane(8192, -0.9)]);

    const seenBuffers: Float32Array[] = [];
    const seenFormats: string[] = [];
    for (const chunk of [chunkA, chunkB, chunkC]) {
      const originalCopyTo = chunk.copyTo;
      chunk.copyTo = (dest, opts) => {
        seenBuffers.push(dest);
        seenFormats.push(opts.format);
        originalCopyTo(dest, opts);
      };
    }

    const pyramid = await extractChunkedPeakMipmaps(toAsyncStream([chunkA, chunkB, chunkC]));
    expect(pyramid).not.toBeNull();
    expect(seenFormats.every((fmt) => fmt === "f32-planar")).toBe(true);
    // chunkA (2 planes) + chunkB (2 planes) share the initial scratch instance.
    expect(seenBuffers[0]).toBe(seenBuffers[1]);
    expect(seenBuffers[0]).toBe(seenBuffers[2]);
    expect(seenBuffers[0]).toBe(seenBuffers[3]);
    // chunkC (8192 > initial scratch) grows once and reuses across both planes.
    expect(seenBuffers[4]).toBe(seenBuffers[5]);
    expect(seenBuffers[4]?.length).toBeGreaterThanOrEqual(8192);
  });

  it("closes chunk handle in finally when copyTo throws", async () => {
    const failingChunk = createMockChunk([makeConstantPlane(256, 0.5)], 48_000, {
      throwOnCopyTo: new Error("copyTo failure"),
    });

    await expect(extractChunkedPeakMipmaps(toAsyncStream([failingChunk]))).rejects.toThrow(
      "copyTo failure",
    );
    expect(failingChunk.closeSpy).toHaveBeenCalledTimes(1);
  });

  it("carries partial blocks across Opus (960), AAC (1024), and MP3 (1152) chunks and flushes EOF", async () => {
    // Opus: 960 = 3 * 256 + 192; AAC: 1024 -> 64 completes block 3 + 3*256 + 128;
    // MP3: 1152 -> 128 completes block 7 + 4*256 = exact 12 blocks total (3136 frames).
    // Add 100 trailing frames -> 13 blocks total (3236 frames) to verify EOF partial flush.
    const opusLeft = makeConstantPlane(960, 0.1);
    const opusRight = makeConstantPlane(960, -0.2);
    opusRight[900] = -0.75; // falls inside block 3 (frames 768..1023)

    const aacLeft = makeConstantPlane(1024, 0.15);
    const aacRight = makeConstantPlane(1024, 0.3);
    aacLeft[10] = 0.9; // global frame 970, also inside block 3 -> overrides -0.75

    const mp3Left = makeConstantPlane(1152, 0.4);
    const mp3Right = makeConstantPlane(1152, -0.35);

    const tailLeft = makeConstantPlane(100, -0.85);
    const tailRight = makeConstantPlane(100, 0.2);

    const chunks = [
      createMockChunk([opusLeft, opusRight], 44_100),
      createMockChunk([aacLeft, aacRight], 44_100),
      createMockChunk([mp3Left, mp3Right], 44_100),
      createMockChunk([tailLeft, tailRight], 44_100),
    ];

    const pyramid = await extractChunkedPeakMipmaps(toAsyncStream(chunks));
    expect(pyramid).not.toBeNull();
    if (!pyramid) {
      throw new Error("Expected non-null pyramid");
    }

    expect(pyramid.header.baseBlockSamples).toBe(256);
    expect(pyramid.header.sampleRateHz).toBe(44_100);
    expect(pyramid.header.sourceChannelCount).toBe(2);
    expect(pyramid.header.totalSamples).toBe(960 + 1024 + 1152 + 100);
    expect(pyramid.levels[0]?.length).toBe(13);
    expect(pyramid.levels[0]?.[0]).toBeCloseTo(0.2, 5);
    expect(pyramid.levels[0]?.[3]).toBeCloseTo(0.9, 5);
    expect(pyramid.levels[0]?.[12]).toBeCloseTo(0.85, 5);

    // Level lengths: 13 -> 7 -> 4 -> 2 -> 1 (stops at length <= 1)
    expect(pyramid.header.levelBlockCounts).toEqual([13, 7, 4, 2, 1]);
    expect(pyramid.header.levelCount).toBe(5);
    expect(pyramid.levels[4]?.[0]).toBeCloseTo(0.9, 5);
  });

  it("caps mipmap hierarchy at MAX_MIPMAP_LEVELS (8)", async () => {
    const frames = 256 * 300; // 300 blocks -> would need >8 levels without cap
    const chunk = createMockChunk([makeConstantPlane(frames, 0.5)], 48_000);
    const pyramid = await extractChunkedPeakMipmaps(toAsyncStream([chunk]));

    expect(pyramid).not.toBeNull();
    expect(pyramid?.header.levelCount).toBe(MAX_MIPMAP_LEVELS);
    expect(pyramid?.levels).toHaveLength(MAX_MIPMAP_LEVELS);
  });

  it("enforces maxChunks bound and AbortSignal while closing chunks", async () => {
    const chunk1 = createMockChunk([makeConstantPlane(256, 0.2)]);
    const chunk2 = createMockChunk([makeConstantPlane(256, 0.4)]);

    await expect(
      extractChunkedPeakMipmaps(toAsyncStream([chunk1, chunk2]), { maxChunks: 1 }),
    ).rejects.toThrow(RangeError);
    expect(chunk1.closeSpy).toHaveBeenCalledTimes(1);
    expect(chunk2.closeSpy).toHaveBeenCalledTimes(1);

    const controller = new AbortController();
    const midChunk1 = createMockChunk([makeConstantPlane(256, 0.3)]);
    const midChunk2 = createMockChunk([makeConstantPlane(256, 0.4)]);
    async function* abortingStream(): AsyncIterable<AudioChunkSampleView> {
      yield midChunk1;
      controller.abort();
      yield midChunk2;
    }
    await expect(
      extractChunkedPeakMipmaps(abortingStream(), { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(midChunk1.closeSpy).toHaveBeenCalledTimes(1);
    expect(midChunk2.closeSpy).toHaveBeenCalledTimes(1);
    expect(midChunk2.copyToSpy).not.toHaveBeenCalled();

    const preAborted = new AbortController();
    preAborted.abort();
    const untouched = createMockChunk([makeConstantPlane(256, 0.3)]);
    await expect(
      extractChunkedPeakMipmaps(toAsyncStream([untouched]), { signal: preAborted.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("encodes and decodes exact MJPK v1 offsets including u64 totalSamples > 2^32 and unaligned views", () => {
    const largeTotalSamples = 5_000_000_123; // > 2^32, <= Number.MAX_SAFE_INTEGER
    const pyramid: PeakMipmapPyramid = {
      header: {
        baseBlockSamples: 256,
        sampleRateHz: 48_000,
        sourceChannelCount: 2,
        levelCount: 2,
        totalSamples: largeTotalSamples,
        levelBlockCounts: [3, 2],
      },
      levels: [new Float32Array([0.25, 0.9, 0.5]), new Float32Array([0.9, 0.5])],
    };

    const encoded = encodePeakMipmapBinary(pyramid);
    expect(encoded.byteLength).toBe(32 + 2 * 4 + (3 + 2) * 4);
    expect(Array.from(encoded.subarray(0, 4))).toEqual([0x4d, 0x4a, 0x50, 0x4b]);

    // Copy into offset +1 so byteOffset % 4 !== 0
    const padded = new Uint8Array(encoded.byteLength + 3);
    padded.set(encoded, 1);
    const unalignedSlice = padded.subarray(1, 1 + encoded.byteLength);
    expect(unalignedSlice.byteOffset % 4).toBe(1);

    const decoded = decodePeakMipmapBinary(unalignedSlice);
    expect(decoded.header).toEqual(pyramid.header);
    expect(Array.from(decoded.levels[0] ?? [])).toEqual(Array.from(pyramid.levels[0] ?? []));
    expect(Array.from(decoded.levels[1] ?? [])).toEqual(Array.from(pyramid.levels[1] ?? []));
  });

  it("rejects invalid MJPK magic, version, truncated length, and unsafe u64 totalSamples", () => {
    const valid = encodePeakMipmapBinary({
      header: {
        baseBlockSamples: 256,
        sampleRateHz: 48_000,
        sourceChannelCount: 1,
        levelCount: 1,
        totalSamples: 256,
        levelBlockCounts: [1],
      },
      levels: [new Float32Array([0.5])],
    });

    expect(() => decodePeakMipmapBinary(valid.subarray(0, 16))).toThrow();
    expect(() => decodePeakMipmapBinary(valid.subarray(0, valid.byteLength - 1))).toThrow();

    const badMagic = new Uint8Array(valid);
    badMagic[0] = 0x00;
    expect(() => decodePeakMipmapBinary(badMagic)).toThrow();

    const badVersion = new Uint8Array(valid);
    new DataView(badVersion.buffer).setUint32(4, 99, true);
    expect(() => decodePeakMipmapBinary(badVersion)).toThrow();

    const unsafeSamples = new Uint8Array(valid);
    new DataView(unsafeSamples.buffer).setBigUint64(24, BigInt(Number.MAX_SAFE_INTEGER) + 1n, true);
    expect(() => decodePeakMipmapBinary(unsafeSamples)).toThrow();

    const badLevelCount = new Uint8Array(valid);
    new DataView(badLevelCount.buffer).setUint32(20, MAX_MIPMAP_LEVELS + 1, true);
    expect(() => decodePeakMipmapBinary(badLevelCount)).toThrow(RangeError);

    expect(() =>
      encodePeakMipmapBinary({
        header: {
          baseBlockSamples: 256,
          sampleRateHz: 48_000,
          sourceChannelCount: 1,
          levelCount: 1,
          totalSamples: Number.MAX_SAFE_INTEGER + 1,
          levelBlockCounts: [1],
        },
        levels: [new Float32Array([0.5])],
      }),
    ).toThrow(RangeError);
  });

  it("writeAssetPeakMipmaps handles no-audio-track, empty-audio, and valid MJPK write", async () => {
    const dummySource = new Blob(["audio"]);
    const audioMetadata: IngestAudioMetadata = {
      audioCodec: "mp4a.40.2",
      sampleRateHz: 48_000,
      channelCount: 2,
      durationFlicks: 705_600_000,
    };

    const writePeaksSpy = vi.fn<(assetSha256: string, mjpkBytes: Uint8Array) => Promise<void>>(
      async () => undefined,
    );
    const openAudioChunksSpy = vi.fn(() => toAsyncStream([]));
    const audioSource: IAudioChunkSource = { openAudioChunks: openAudioChunksSpy };

    const noAudioResult = await writeAssetPeakMipmaps({
      assetSha256: "abc123",
      audioMetadata: null,
      source: dummySource,
      audioSource,
      blobStore: { writePeaks: writePeaksSpy },
    });
    expect(noAudioResult).toEqual({ status: "skipped", reason: "no-audio-track" });
    expect(openAudioChunksSpy).not.toHaveBeenCalled();

    const emptyResult = await writeAssetPeakMipmaps({
      assetSha256: "abc123",
      audioMetadata,
      source: dummySource,
      audioSource,
      blobStore: { writePeaks: writePeaksSpy },
    });
    expect(emptyResult).toEqual({ status: "skipped", reason: "empty-audio" });
    expect(writePeaksSpy).not.toHaveBeenCalled();

    const validChunks = [createMockChunk([makeConstantPlane(512, 0.75)], 48_000)];
    const validResult = await writeAssetPeakMipmaps({
      assetSha256: "abc123",
      audioMetadata,
      source: dummySource,
      audioSource: { openAudioChunks: () => toAsyncStream(validChunks) },
      blobStore: { writePeaks: writePeaksSpy },
    });

    expect(validResult).toEqual({
      status: "written",
      byteLength: 32 + 2 * 4 + 3 * 4,
      levelCount: 2,
      totalSamples: 512,
    });
    expect(writePeaksSpy).toHaveBeenCalledTimes(1);
    const writtenBytes = writePeaksSpy.mock.calls[0]?.[1];
    expect(writtenBytes).toBeInstanceOf(Uint8Array);
    if (writtenBytes) {
      const decoded = decodePeakMipmapBinary(writtenBytes);
      expect(decoded.header.totalSamples).toBe(512);
      expect(decoded.levels[0]?.[0]).toBeCloseTo(0.75, 5);
    }
  });
});
