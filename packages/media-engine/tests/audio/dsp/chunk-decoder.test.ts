import { describe, expect, it, vi } from "vitest";
import {
  AUDIO_DECODE_MARGIN_SEC,
  AudioDecodeError,
  type AudioSampleHandle,
  accumulatePlaneToStereo,
  assertCleanAudioSummary,
  ChunkAudioDecoder,
  createAudioHandleAuditor,
  type IAudioDecoderBackend,
  type IOpenAudioTrackSink,
  SURROUND_DOWNMIX_GAIN,
} from "../../../src/audio/dsp";

interface MockSampleOptions {
  readonly sampleRate: number;
  readonly timestampSec: number;
  readonly planes: readonly Float32Array[];
  readonly numberOfFrames?: number;
  readonly copyToOverride?: () => void;
}

interface MockSampleRecord {
  readonly handle: AudioSampleHandle;
  closeCount: number;
  readonly copyCalls: Array<{ destLength: number; planeIndex: number; format: string }>;
}

function createMockSample(opts: MockSampleOptions): MockSampleRecord {
  const frameCount = opts.numberOfFrames ?? opts.planes[0]?.length ?? 0;
  const copyCalls: MockSampleRecord["copyCalls"] = [];
  const rec: MockSampleRecord = {
    closeCount: 0,
    copyCalls,
    handle: {
      format: "f32-planar",
      sampleRate: opts.sampleRate,
      numberOfFrames: frameCount,
      numberOfChannels: opts.planes.length,
      timestampSec: opts.timestampSec,
      durationSec: frameCount / opts.sampleRate,
      copyTo(dest, copyOpts) {
        copyCalls.push({
          destLength: dest.length,
          planeIndex: copyOpts.planeIndex,
          format: copyOpts.format,
        });
        if (opts.copyToOverride) return opts.copyToOverride();
        const plane = opts.planes[copyOpts.planeIndex];
        if (!plane) throw new RangeError(`Missing plane ${copyOpts.planeIndex}`);
        dest.set(plane.subarray(0, frameCount));
      },
      close() {
        rec.closeCount += 1;
      },
    },
  };
  return rec;
}

interface BackendHooks {
  readonly onQuery?: (startSec: number, endSec: number) => void;
  readonly onReturn?: () => void;
  readonly onDispose?: () => void;
  readonly onOpen?: (source: Blob) => void;
  readonly onYield?: (index: number) => void;
}

function createMockBackend(
  samplesForWindow: (startSec: number, endSec: number) => readonly AudioSampleHandle[],
  hooks?: BackendHooks,
): IAudioDecoderBackend {
  return {
    async openTrackSink(source: Blob): Promise<IOpenAudioTrackSink> {
      hooks?.onOpen?.(source);
      return {
        sink: {
          samples(startSec: number, endSec: number): AsyncIterable<AudioSampleHandle> {
            hooks?.onQuery?.(startSec, endSec);
            const items = samplesForWindow(startSec, endSec);
            return {
              [Symbol.asyncIterator](): AsyncIterator<AudioSampleHandle> {
                let idx = 0;
                return {
                  async next() {
                    if (idx >= items.length) return { done: true, value: undefined };
                    const value = items[idx] as AudioSampleHandle;
                    hooks?.onYield?.(idx);
                    idx += 1;
                    return { done: false, value };
                  },
                  async return() {
                    hooks?.onReturn?.();
                    return { done: true, value: undefined };
                  },
                };
              },
            };
          },
        },
        dispose: () => hooks?.onDispose?.(),
      };
    },
  };
}

function buildSinePackets(
  sampleRateHz: number,
  freqHz: number,
  packetFrames: number,
  packetCount: number,
): MockSampleRecord[] {
  const packets: MockSampleRecord[] = [];
  for (let p = 0; p < packetCount; p += 1) {
    const startFrame = p * packetFrames;
    const data = Float32Array.from({ length: packetFrames }, (_, i) =>
      Math.sin((2 * Math.PI * freqHz * (startFrame + i)) / sampleRateHz),
    );
    packets.push(
      createMockSample({
        sampleRate: sampleRateHz,
        timestampSec: startFrame / sampleRateHz,
        planes: [data, data],
      }),
    );
  }
  return packets;
}

async function runWindow(
  decoder: ChunkAudioDecoder,
  frameCount: number,
  opts?: {
    stemId?: string;
    source?: Blob;
    sourceStartFrame?: number;
    maxSamplesPerWindow?: number;
    signal?: AbortSignal;
  },
): Promise<{ left: Float32Array; right: Float32Array; written: number }> {
  const left = new Float32Array(frameCount);
  const right = new Float32Array(frameCount);
  const written = await decoder.decodeStereoWindow({
    stemId: opts?.stemId ?? "stem",
    source: opts?.source ?? new Blob(["x"]),
    sourceStartFrame: opts?.sourceStartFrame ?? 0,
    frameCount,
    targetSampleRateHz: 48_000,
    targetLeft: left,
    targetRight: right,
    maxSamplesPerWindow: opts?.maxSamplesPerWindow,
    signal: opts?.signal,
  });
  return { left, right, written };
}

describe("createAudioHandleAuditor", () => {
  it("tracks idempotent WeakSet open, double-close, and clean summary assertions", () => {
    const auditor = createAudioHandleAuditor(1);
    const s1 = createMockSample({ sampleRate: 48_000, timestampSec: 0, planes: [] }).handle;
    const s2 = createMockSample({ sampleRate: 48_000, timestampSec: 0, planes: [] }).handle;

    auditor.onAudioOpen(s1);
    auditor.onAudioOpen(s1);
    expect(auditor.getSummary()).toEqual({
      openedHandles: 1,
      closedHandles: 0,
      leakedHandles: 1,
      maxConcurrentOpenHandles: 1,
      doubleCloseViolations: 0,
    });
    expect(() => assertCleanAudioSummary(auditor.getSummary(), 1)).toThrow(/leak/i);

    auditor.onAudioClose(s1);
    expect(() => assertCleanAudioSummary(auditor.getSummary(), 1)).not.toThrow();

    auditor.onAudioClose(s1);
    auditor.onAudioClose(s2);
    expect(auditor.getSummary().doubleCloseViolations).toBe(2);
    expect(() => assertCleanAudioSummary(auditor.getSummary(), 1)).toThrow(/double-close/i);
  });
});

describe("accumulatePlaneToStereo", () => {
  it("downmixes mono, stereo, 3ch, and 5.1 BS.775 center/LFE channels accurately", () => {
    const left = new Float32Array(2);
    const right = new Float32Array(2);
    const plane = new Float32Array([1.0, 0.5]);

    accumulatePlaneToStereo(2, 6, plane, 2, left, right);
    expect(left[0]).toBeCloseTo(SURROUND_DOWNMIX_GAIN, 6);
    expect(right[0]).toBeCloseTo(SURROUND_DOWNMIX_GAIN, 6);

    accumulatePlaneToStereo(3, 6, plane, 2, left, right);
    expect(left[0]).toBeCloseTo(SURROUND_DOWNMIX_GAIN, 6);
    expect(right[0]).toBeCloseTo(SURROUND_DOWNMIX_GAIN, 6);

    left.fill(0);
    right.fill(0);
    accumulatePlaneToStereo(0, 1, plane, 2, left, right);
    expect(left[0]).toBeCloseTo(1.0, 6);
    expect(right[0]).toBeCloseTo(1.0, 6);
  });
});

describe("ChunkAudioDecoder", () => {
  it("passes f32-planar + subarray length and closes 0ch/0frame/pre-roll samples", async () => {
    const auditor = createAudioHandleAuditor(1);
    const zeroCh = createMockSample({ sampleRate: 48_000, timestampSec: 0, planes: [] });
    const zeroFrames = createMockSample({
      sampleRate: 48_000,
      timestampSec: 0,
      planes: [new Float32Array(0)],
      numberOfFrames: 0,
    });
    const preRoll = createMockSample({
      sampleRate: 48_000,
      timestampSec: -0.02,
      planes: [new Float32Array(480).fill(1)],
    });
    const valid = createMockSample({
      sampleRate: 48_000,
      timestampSec: 0,
      planes: [new Float32Array(128).fill(0.25), new Float32Array(128).fill(-0.25)],
    });

    const decoder = new ChunkAudioDecoder(
      createMockBackend(() => [zeroCh.handle, zeroFrames.handle, preRoll.handle, valid.handle]),
      auditor,
    );
    const { left, right } = await runWindow(decoder, 128, { stemId: "voice-1" });

    expect(valid.copyCalls).toEqual([
      { destLength: 128, planeIndex: 0, format: "f32-planar" },
      { destLength: 128, planeIndex: 1, format: "f32-planar" },
    ]);
    expect([
      zeroCh.closeCount,
      zeroFrames.closeCount,
      preRoll.closeCount,
      valid.closeCount,
    ]).toEqual([1, 1, 1, 1]);
    expect(left[0]).toBeCloseTo(0.25, 5);
    expect(right[0]).toBeCloseTo(-0.25, 5);
    assertCleanAudioSummary(auditor.getSummary(), 1);
    decoder.dispose();
  });

  it("queries symmetric +/- 0.05 s margin for boundary and right-hand interpolation packets", async () => {
    const querySpy = vi.fn();
    const boundary = createMockSample({
      sampleRate: 48_000,
      timestampSec: 2.99,
      planes: [new Float32Array(Math.round(0.021 * 48_000)).fill(0.75)],
    });
    const rightTail = createMockSample({
      sampleRate: 44_100,
      timestampSec: 3.01,
      planes: [new Float32Array(512).fill(0.75)],
    });

    const decoder = new ChunkAudioDecoder(
      createMockBackend(() => [boundary.handle, rightTail.handle], { onQuery: querySpy }),
    );
    const { left, right } = await runWindow(decoder, 480, {
      stemId: "music",
      sourceStartFrame: 3 * 48_000,
    });

    const [startArg, endArg] = querySpy.mock.calls[0] as [number, number];
    expect(startArg).toBeCloseTo(3.0 - AUDIO_DECODE_MARGIN_SEC, 6);
    expect(endArg).toBeCloseTo(3.01 + AUDIO_DECODE_MARGIN_SEC, 6);
    expect(left[0]).toBeCloseTo(0.75, 5);
    expect(right[479]).toBeCloseTo(0.75, 5);
    decoder.dispose();
  });

  it("invokes iterator.return() on AbortSignal, maxSamplesPerWindow, and thrown errors", async () => {
    const returnOnAbort = vi.fn();
    const controller = new AbortController();
    const abortSamples = buildSinePackets(48_000, 440, 256, 5);
    const auditor = createAudioHandleAuditor(1);
    const abortDecoder = new ChunkAudioDecoder(
      createMockBackend(() => abortSamples.map((s) => s.handle), {
        onReturn: returnOnAbort,
        onYield: (idx) => {
          if (idx === 1) controller.abort();
        },
      }),
      auditor,
    );
    await expect(
      runWindow(abortDecoder, 1024, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(returnOnAbort).toHaveBeenCalledTimes(1);
    assertCleanAudioSummary(auditor.getSummary(), 1);
    abortDecoder.dispose();

    const returnOnCap = vi.fn();
    const capSamples = buildSinePackets(48_000, 440, 256, 5);
    const capDecoder = new ChunkAudioDecoder(
      createMockBackend(() => capSamples.map((s) => s.handle), { onReturn: returnOnCap }),
    );
    await runWindow(capDecoder, 1024, { maxSamplesPerWindow: 2 });
    expect(returnOnCap).toHaveBeenCalledTimes(1);
    capDecoder.dispose();

    const returnOnThrow = vi.fn();
    const badSample = createMockSample({
      sampleRate: 48_000,
      timestampSec: 0,
      planes: [new Float32Array(64)],
      copyToOverride: () => {
        throw new Error("boom");
      },
    });
    const throwDecoder = new ChunkAudioDecoder(
      createMockBackend(() => [badSample.handle], { onReturn: returnOnThrow }),
    );
    await expect(runWindow(throwDecoder, 64, { stemId: "bad" })).rejects.toBeInstanceOf(
      AudioDecodeError,
    );
    expect(returnOnThrow).toHaveBeenCalledTimes(1);
    expect(badSample.closeCount).toBe(1);
    throwDecoder.dispose();
  });

  it("resamples 44.1 kHz -> 48 kHz continuously across 1024-frame packet seams without spikes", async () => {
    const packets = buildSinePackets(44_100, 440, 1024, 6);
    const decoder = new ChunkAudioDecoder(createMockBackend(() => packets.map((p) => p.handle)));
    const { left } = await runWindow(decoder, 4096, { stemId: "sine" });

    let maxErr = 0;
    for (let i = 0; i < 4096; i += 1) {
      const expected = Math.sin((2 * Math.PI * 440 * i) / 48_000);
      maxErr = Math.max(maxErr, Math.abs((left[i] ?? 0) - expected));
    }
    expect(maxErr).toBeLessThan(0.01);
    decoder.dispose();
  });

  it("isolates resampler state across interleaved stems and overlapping voice windows", async () => {
    const voicePackets = buildSinePackets(44_100, 220, 1024, 16);
    const musicPackets = buildSinePackets(44_100, 880, 1024, 16);
    const voiceBlob = new Blob(["voice"]);
    const musicBlob = new Blob(["music"]);
    const decoder = new ChunkAudioDecoder({
      async openTrackSink(source: Blob) {
        const list = source === voiceBlob ? voicePackets : musicPackets;
        return await createMockBackend(() => list.map((p) => p.handle)).openTrackSink(source);
      },
    });

    await runWindow(decoder, 1024, { stemId: "voice", source: voiceBlob, sourceStartFrame: 0 });
    const musicRes = await runWindow(decoder, 1024, {
      stemId: "music",
      source: musicBlob,
      sourceStartFrame: 1200,
    });
    const voiceOverlap = await runWindow(decoder, 1024, {
      stemId: "voice",
      source: voiceBlob,
      sourceStartFrame: 512,
    });
    expect(musicRes.left[0]).toBeCloseTo(Math.sin((2 * Math.PI * 880 * 1200) / 48_000), 2);
    expect(voiceOverlap.left[0]).toBeCloseTo(Math.sin((2 * Math.PI * 220 * 512) / 48_000), 2);
    decoder.dispose();
  });

  it("folds 5.1 center-only dialogue equally to L/R and manages cached sink lifecycle", async () => {
    const openSpy = vi.fn();
    const disposeSpy = vi.fn();
    const silence = new Float32Array(64);
    const center = new Float32Array(64).fill(1.0);
    const surround = createMockSample({
      sampleRate: 48_000,
      timestampSec: 0,
      planes: [silence, silence, center, silence, silence, silence],
    });
    const blobA = new Blob(["A"]);
    const blobB = new Blob(["B"]);
    const decoder = new ChunkAudioDecoder(
      createMockBackend(() => [surround.handle], { onOpen: openSpy, onDispose: disposeSpy }),
    );

    const first = await runWindow(decoder, 64, { stemId: "stem-a", source: blobA });
    await runWindow(decoder, 64, { stemId: "stem-a", source: blobA });
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(first.left[0]).toBeCloseTo(SURROUND_DOWNMIX_GAIN, 5);
    expect(first.right[0]).toBeCloseTo(SURROUND_DOWNMIX_GAIN, 5);

    await runWindow(decoder, 64, { stemId: "stem-a", source: blobB });
    expect(openSpy).toHaveBeenCalledTimes(2);
    expect(disposeSpy).toHaveBeenCalledTimes(1);

    decoder.evictUnusedStems(new Set());
    expect(disposeSpy).toHaveBeenCalledTimes(2);
    decoder.dispose();
  });
});
