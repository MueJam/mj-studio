import { describe, expect, it } from "vitest";
import {
  clampChunkDurationSec,
  RollingChunkAudioMixer,
} from "../../../src/audio/dsp/rolling-chunk-mixer";
import {
  type ApplyDuckingParams,
  AudioDecodeError,
  type AudioStemClipSpec,
  DEFAULT_CHUNK_DURATION_SEC,
  type DecodeAudioWindowParams,
  type IChunkAudioDecoderPort,
  type IDuckingProcessorPort,
  MAX_CHUNK_DURATION_SEC,
  MIN_CHUNK_DURATION_SEC,
} from "../../../src/audio/dsp/types";

const TEST_SAMPLE_RATE_HZ = 100;
const TEST_LOOKAHEAD_FRAMES = 10;

interface MockDecoderState {
  readonly calls: DecodeAudioWindowParams[];
  readonly evictedSets: ReadonlySet<string>[];
  disposeCalls: number;
}

function createMockDecoder(
  fillFn: (params: DecodeAudioWindowParams) => number = (params) => params.frameCount,
): { decoder: IChunkAudioDecoderPort; state: MockDecoderState } {
  const state: MockDecoderState = {
    calls: [],
    evictedSets: [],
    disposeCalls: 0,
  };
  const decoder: IChunkAudioDecoderPort = {
    async decodeStereoWindow(params) {
      state.calls.push(params);
      return fillFn(params);
    },
    evictUnusedStems(activeStemIds) {
      state.evictedSets.push(new Set(activeStemIds));
    },
    dispose() {
      state.disposeCalls += 1;
    },
  };
  return { decoder, state };
}

interface RecordedDuckerCall {
  readonly musicCopyLeft?: Float32Array;
  readonly sidechainCopyLeft: Float32Array;
  readonly sidechainCopyRight: Float32Array;
  readonly frameCount: number;
}

function createMockDucker(lookaheadFrames = TEST_LOOKAHEAD_FRAMES) {
  let resets = 0;
  const advanceCalls: RecordedDuckerCall[] = [];
  const applyCalls: RecordedDuckerCall[] = [];

  const ducker: IDuckingProcessorPort = {
    lookaheadFrames,
    envelopeLin: 0,
    reset() {
      resets += 1;
    },
    advanceEnvelopeOnly(sidechainLeft, sidechainRight, frameCount) {
      advanceCalls.push({
        sidechainCopyLeft: sidechainLeft.slice(0, frameCount + lookaheadFrames),
        sidechainCopyRight: sidechainRight.slice(0, frameCount + lookaheadFrames),
        frameCount,
      });
    },
    applyDuckingInPlace(params: ApplyDuckingParams) {
      applyCalls.push({
        musicCopyLeft: params.musicLeft.slice(0, params.frameCount),
        sidechainCopyLeft: params.sidechainLeft.slice(0, params.frameCount + lookaheadFrames),
        sidechainCopyRight: params.sidechainRight.slice(0, params.frameCount + lookaheadFrames),
        frameCount: params.frameCount,
      });
      for (let i = 0; i < params.frameCount; i += 1) {
        params.musicLeft[i] = (params.musicLeft[i] ?? 0) * 0.5;
        params.musicRight[i] = (params.musicRight[i] ?? 0) * 0.5;
      }
    },
  };

  return { ducker, resetCalls: () => resets, advanceCalls, applyCalls };
}

function makeMixer(
  decoder: IChunkAudioDecoderPort,
  ducker: IDuckingProcessorPort,
  chunkDurationSec = 2,
): RollingChunkAudioMixer {
  return new RollingChunkAudioMixer({
    decoder,
    ducker,
    sampleRateHz: TEST_SAMPLE_RATE_HZ,
    chunkDurationSec,
  });
}

function makeClip(overrides: Partial<AudioStemClipSpec>): AudioStemClipSpec {
  return {
    stemId: overrides.stemId ?? "stem-1",
    role: overrides.role ?? "music",
    source: overrides.source ?? new Blob(["audio"]),
    timelineStartFrame: overrides.timelineStartFrame ?? 0,
    sourceStartFrame: overrides.sourceStartFrame ?? 0,
    frameCount: overrides.frameCount ?? 100,
    gainLinear: overrides.gainLinear,
  };
}

describe("clampChunkDurationSec", () => {
  it("clamps durations strictly to [2, 4] seconds with 3s default", () => {
    expect(clampChunkDurationSec(undefined)).toBe(DEFAULT_CHUNK_DURATION_SEC);
    expect(clampChunkDurationSec(Number.NaN)).toBe(DEFAULT_CHUNK_DURATION_SEC);
    expect(clampChunkDurationSec(Number.POSITIVE_INFINITY)).toBe(DEFAULT_CHUNK_DURATION_SEC);
    expect(clampChunkDurationSec(0.5)).toBe(MIN_CHUNK_DURATION_SEC);
    expect(clampChunkDurationSec(2.75)).toBe(2.75);
    expect(clampChunkDurationSec(10)).toBe(MAX_CHUNK_DURATION_SEC);
  });
});

describe("RollingChunkAudioMixer", () => {
  it("reuses staging buffers across calls and clamps frameCount to windowFrames", async () => {
    const { decoder } = createMockDecoder((params) => {
      params.targetLeft.fill(0.25, params.targetOffset ?? 0, params.frameCount);
      params.targetRight.fill(0.5, params.targetOffset ?? 0, params.frameCount);
      return params.frameCount;
    });
    const { ducker } = createMockDucker();
    const mixer = makeMixer(decoder, ducker);

    const first = await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 500,
      stems: [makeClip({ stemId: "other-1", role: "other", frameCount: 400 })],
      duckingEnabled: false,
    });
    const second = await mixer.mixWindowAtFrame({
      startFrame: 200,
      frameCount: 50,
      stems: [makeClip({ stemId: "other-1", role: "other", frameCount: 400 })],
      duckingEnabled: false,
    });

    expect(first.frameCount).toBe(200);
    expect(second.frameCount).toBe(50);
    expect(first.sampleRateHz).toBe(TEST_SAMPLE_RATE_HZ);
    expect(second.left).toBe(first.left);
    expect(second.right).toBe(first.right);
    expect(second.left[0]).toBeCloseTo(0.25);
    expect(second.right[49]).toBeCloseTo(0.5);
  });

  it("sums overlapping clips via reusable scratch buffers at targetOffset 0", async () => {
    const valuesByStem = new Map<string, number>([
      ["music-a", 0.2],
      ["music-b", 0.4],
    ]);
    const { decoder, state } = createMockDecoder((params) => {
      const value = valuesByStem.get(params.stemId) ?? 0;
      params.targetLeft.fill(value, 0, params.frameCount);
      params.targetRight.fill(-value, 0, params.frameCount);
      return params.frameCount;
    });
    const { ducker, applyCalls } = createMockDucker();
    const mixer = makeMixer(decoder, ducker);

    const chunk = await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 50,
      stems: [
        makeClip({ stemId: "music-a", role: "music", frameCount: 50 }),
        makeClip({ stemId: "music-b", role: "music", frameCount: 50 }),
      ],
      duckingEnabled: true,
    });

    expect(state.calls).toHaveLength(2);
    expect(state.calls[0]?.targetOffset).toBe(0);
    expect(state.calls[1]?.targetOffset).toBe(0);
    expect(state.calls[0]?.targetLeft).toBe(state.calls[1]?.targetLeft);
    expect(state.calls[0]?.targetRight).toBe(state.calls[1]?.targetRight);
    expect(applyCalls).toHaveLength(1);
    expect(applyCalls[0]?.musicCopyLeft?.[10]).toBeCloseTo(0.6);
    expect(chunk.left[10]).toBeCloseTo(0.3);
    expect(chunk.right[10]).toBeCloseTo(-0.3);
  });

  it("accumulates other stems directly unducked alongside voice and music", async () => {
    const valuesByStem = new Map<string, number>([
      ["voice-1", 0.1],
      ["music-1", 0.4],
      ["sfx-1", 0.3],
    ]);
    const { decoder } = createMockDecoder((params) => {
      const value = valuesByStem.get(params.stemId) ?? 0;
      params.targetLeft.fill(value, 0, params.frameCount);
      params.targetRight.fill(value, 0, params.frameCount);
      return params.frameCount;
    });
    const { ducker, applyCalls } = createMockDucker();
    const mixer = makeMixer(decoder, ducker);

    const chunk = await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 20,
      stems: [
        makeClip({ stemId: "voice-1", role: "voice", frameCount: 40 }),
        makeClip({ stemId: "music-1", role: "music", frameCount: 40 }),
        makeClip({ stemId: "sfx-1", role: "other", frameCount: 40 }),
      ],
      duckingEnabled: true,
    });

    expect(applyCalls[0]?.musicCopyLeft?.[0]).toBeCloseTo(0.4);
    expect(chunk.left[0]).toBeCloseTo(0.1 + 0.2 + 0.3);
    expect(chunk.right[0]).toBeCloseTo(0.1 + 0.2 + 0.3);
  });

  it("computes mid-window and pre-window clip offsets and lookahead-only voice overlap", async () => {
    const { decoder, state } = createMockDecoder((params) => {
      const marker = params.stemId === "voice-lookahead" ? 0.5 : 0.25;
      params.targetLeft.fill(marker, 0, params.frameCount);
      params.targetRight.fill(marker, 0, params.frameCount);
      return params.frameCount;
    });
    const { ducker, applyCalls } = createMockDucker(10);
    const mixer = makeMixer(decoder, ducker);

    const chunk = await mixer.mixWindowAtFrame({
      startFrame: 100,
      frameCount: 50,
      stems: [
        makeClip({
          stemId: "music-early",
          role: "music",
          timelineStartFrame: 80,
          sourceStartFrame: 500,
          frameCount: 40,
        }),
        makeClip({
          stemId: "other-late",
          role: "other",
          timelineStartFrame: 130,
          sourceStartFrame: 10,
          frameCount: 40,
        }),
        makeClip({
          stemId: "voice-lookahead",
          role: "voice",
          timelineStartFrame: 152,
          sourceStartFrame: 7,
          frameCount: 20,
        }),
        makeClip({
          stemId: "music-lookahead",
          role: "music",
          timelineStartFrame: 152,
          sourceStartFrame: 0,
          frameCount: 20,
        }),
      ],
      duckingEnabled: true,
    });

    expect(state.calls.map((c) => c.stemId)).toEqual([
      "music-early",
      "other-late",
      "voice-lookahead",
    ]);
    expect(state.calls[0]).toMatchObject({
      sourceStartFrame: 520,
      frameCount: 20,
      targetOffset: 0,
    });
    expect(state.calls[1]).toMatchObject({ sourceStartFrame: 10, frameCount: 20, targetOffset: 0 });
    expect(state.calls[2]).toMatchObject({ sourceStartFrame: 7, frameCount: 8, targetOffset: 0 });

    expect(applyCalls[0]?.sidechainCopyLeft[51]).toBe(0);
    expect(applyCalls[0]?.sidechainCopyLeft[52]).toBeCloseTo(0.5);
    expect(chunk.left[0]).toBeCloseTo(0.125);
    expect(chunk.left[19]).toBeCloseTo(0.125);
    expect(chunk.left[20]).toBe(0);
    expect(chunk.left[29]).toBe(0);
    expect(chunk.left[30]).toBeCloseTo(0.25);
    expect(chunk.left[49]).toBeCloseTo(0.25);
  });

  it("applies voice gainLinear before sidechain so muted voice contributes zero ducking", async () => {
    const { decoder } = createMockDecoder((params) => {
      params.targetLeft.fill(0.9, 0, params.frameCount);
      params.targetRight.fill(0.9, 0, params.frameCount);
      return params.frameCount;
    });
    const { ducker, applyCalls } = createMockDucker();
    const mixer = makeMixer(decoder, ducker);

    await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 20,
      stems: [
        makeClip({ stemId: "voice-muted", role: "voice", gainLinear: 0, frameCount: 40 }),
        makeClip({ stemId: "music-1", role: "music", frameCount: 40 }),
      ],
      duckingEnabled: true,
    });

    expect(applyCalls).toHaveLength(1);
    expect(applyCalls[0]?.sidechainCopyLeft.every((sample) => sample === 0)).toBe(true);
    expect(applyCalls[0]?.sidechainCopyRight.every((sample) => sample === 0)).toBe(true);
  });

  it("warms the ducker envelope via advanceEnvelopeOnly when voice plays without music", async () => {
    const { decoder } = createMockDecoder((params) => {
      params.targetLeft.fill(params.stemId === "voice-1" ? 0.8 : 0.4, 0, params.frameCount);
      params.targetRight.fill(params.stemId === "voice-1" ? 0.8 : 0.4, 0, params.frameCount);
      return params.frameCount;
    });
    const { ducker, advanceCalls, applyCalls, resetCalls } = createMockDucker();
    const mixer = makeMixer(decoder, ducker);

    await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 50,
      stems: [makeClip({ stemId: "voice-1", role: "voice", frameCount: 150 })],
      duckingEnabled: true,
    });
    await mixer.mixWindowAtFrame({
      startFrame: 50,
      frameCount: 50,
      stems: [
        makeClip({ stemId: "voice-1", role: "voice", frameCount: 150 }),
        makeClip({ stemId: "music-1", role: "music", timelineStartFrame: 50, frameCount: 100 }),
      ],
      duckingEnabled: true,
    });

    expect(resetCalls()).toBe(0);
    expect(advanceCalls).toHaveLength(1);
    expect(advanceCalls[0]?.frameCount).toBe(50);
    expect(advanceCalls[0]?.sidechainCopyLeft[0]).toBeCloseTo(0.8);
    expect(applyCalls).toHaveLength(1);
    expect(applyCalls[0]?.frameCount).toBe(50);
  });

  it("auto-resets ducker on discontinuous jumps and on explicit seekToFrame", async () => {
    const { decoder } = createMockDecoder();
    const { ducker, resetCalls } = createMockDucker();
    const mixer = makeMixer(decoder, ducker);

    await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 50,
      stems: [],
      duckingEnabled: true,
    });
    await mixer.mixWindowAtFrame({
      startFrame: 50,
      frameCount: 50,
      stems: [],
      duckingEnabled: true,
    });
    expect(resetCalls()).toBe(0);

    await mixer.mixWindowAtFrame({
      startFrame: 120,
      frameCount: 50,
      stems: [],
      duckingEnabled: true,
    });
    expect(resetCalls()).toBe(1);

    mixer.seekToFrame(200);
    expect(resetCalls()).toBe(2);

    await mixer.mixWindowAtFrame({
      startFrame: 200,
      frameCount: 50,
      stems: [],
      duckingEnabled: true,
    });
    expect(resetCalls()).toBe(2);
    expect(() => mixer.seekToFrame(-1)).toThrow(RangeError);
    expect(() => mixer.seekToFrame(1.5)).toThrow(RangeError);
  });

  it("evicts unused stems, delegates dispose, and propagates AudioDecodeError loudly", async () => {
    const { decoder, state } = createMockDecoder();
    const { ducker } = createMockDucker();
    const mixer = makeMixer(decoder, ducker);

    await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 20,
      stems: [
        makeClip({ stemId: "stem-a", role: "voice" }),
        makeClip({ stemId: "stem-b", role: "music" }),
      ],
      duckingEnabled: true,
    });
    await mixer.mixWindowAtFrame({
      startFrame: 20,
      frameCount: 20,
      stems: [makeClip({ stemId: "stem-b", role: "music" })],
      duckingEnabled: true,
    });

    expect(Array.from(state.evictedSets[0] ?? [])).toEqual(["stem-a", "stem-b"]);
    expect(Array.from(state.evictedSets[1] ?? [])).toEqual(["stem-b"]);

    mixer.dispose();
    expect(state.disposeCalls).toBe(1);

    const boom = new AudioDecodeError("stem-bad", 0, "corrupt packet");
    const failingDecoder = createMockDecoder(() => {
      throw boom;
    }).decoder;
    const failingMixer = makeMixer(failingDecoder, ducker);

    await expect(
      failingMixer.mixWindowAtFrame({
        startFrame: 0,
        frameCount: 10,
        stems: [makeClip({ stemId: "stem-bad", role: "voice" })],
        duckingEnabled: true,
      }),
    ).rejects.toBe(boom);
  });
});
