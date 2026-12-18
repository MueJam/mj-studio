import { describe, expect, it } from "vitest";
import {
  computeOnePoleAlpha,
  computeSoftKneeGainReductionDb,
  SoftKneeDucker,
} from "../../../src/audio/dsp/soft-knee-ducking";
import {
  DEFAULT_ATTACK_MS,
  DEFAULT_LOOKAHEAD_MS,
  DEFAULT_RELEASE_MS,
  DEFAULT_SAMPLE_RATE_HZ,
  ENVELOPE_EPSILON,
} from "../../../src/audio/dsp/types";

const BASE_PARAMS = {
  thresholdDb: -24,
  ratio: 4,
  kneeWidthDb: 6,
  attackMs: DEFAULT_ATTACK_MS,
  releaseMs: DEFAULT_RELEASE_MS,
  lookaheadMs: DEFAULT_LOOKAHEAD_MS,
} as const;

function fillSine(target: Float32Array, frequencyHz: number, sampleRateHz: number, amp = 1): void {
  for (let i = 0; i < target.length; i += 1) {
    target[i] = amp * Math.sin((2 * Math.PI * frequencyHz * i) / sampleRateHz);
  }
}

function maxAbsDiff(a: Float32Array, b: Float32Array): number {
  let maxDiff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    if (diff > maxDiff) {
      maxDiff = diff;
    }
  }
  return maxDiff;
}

describe("computeOnePoleAlpha", () => {
  it("returns 0 when timeConstantMs is zero or negative", () => {
    expect(Object.is(computeOnePoleAlpha(48_000, 0), 0)).toBe(true);
    expect(Object.is(computeOnePoleAlpha(48_000, -10), 0)).toBe(true);
  });

  it("matches exp(-1 / (fs * tau)) for 15 ms attack and 250 ms release", () => {
    const attackAlpha = computeOnePoleAlpha(DEFAULT_SAMPLE_RATE_HZ, DEFAULT_ATTACK_MS);
    const releaseAlpha = computeOnePoleAlpha(DEFAULT_SAMPLE_RATE_HZ, DEFAULT_RELEASE_MS);
    expect(attackAlpha).toBeCloseTo(Math.exp(-1 / (48_000 * 0.015)), 12);
    expect(releaseAlpha).toBeCloseTo(Math.exp(-1 / (48_000 * 0.25)), 12);
  });

  it("throws RangeError for non-finite or non-positive sampleRateHz / non-finite timeConstantMs", () => {
    expect(() => computeOnePoleAlpha(0, 15)).toThrow(RangeError);
    expect(() => computeOnePoleAlpha(-48_000, 15)).toThrow(RangeError);
    expect(() => computeOnePoleAlpha(Number.NaN, 15)).toThrow(RangeError);
    expect(() => computeOnePoleAlpha(48_000, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("computeSoftKneeGainReductionDb", () => {
  it("returns 0 across all levels when ratio === 1 (bypass)", () => {
    const bypass = { thresholdDb: -24, ratio: 1, kneeWidthDb: 6 };
    for (const levelDb of [-60, -27, -24, -21, 0]) {
      expect(Object.is(computeSoftKneeGainReductionDb(levelDb, bypass), 0)).toBe(true);
    }
  });

  it("implements exact hard knee when kneeWidthDb === 0", () => {
    const hard = { thresholdDb: -20, ratio: 4, kneeWidthDb: 0 };
    expect(Object.is(computeSoftKneeGainReductionDb(-30, hard), 0)).toBe(true);
    expect(Object.is(computeSoftKneeGainReductionDb(-20.001, hard), 0)).toBe(true);
    expect(Object.is(computeSoftKneeGainReductionDb(-20, hard), 0)).toBe(true);
    expect(computeSoftKneeGainReductionDb(-12, hard)).toBeCloseTo(-6, 12);
  });

  it("is numerically C1-continuous at both knee boundaries T - W_k/2 and T + W_k/2", () => {
    const params = { thresholdDb: -24, ratio: 4, kneeWidthDb: 6 };
    const eps = 1e-5;
    const lower = params.thresholdDb - params.kneeWidthDb / 2;
    const upper = params.thresholdDb + params.kneeWidthDb / 2;

    for (const boundary of [lower, upper]) {
      const leftVal = computeSoftKneeGainReductionDb(boundary - eps, params);
      const midVal = computeSoftKneeGainReductionDb(boundary, params);
      const rightVal = computeSoftKneeGainReductionDb(boundary + eps, params);
      expect(Math.abs(midVal - leftVal)).toBeLessThan(1e-4);
      expect(Math.abs(rightVal - midVal)).toBeLessThan(1e-4);

      const leftSlope = (midVal - leftVal) / eps;
      const rightSlope = (rightVal - midVal) / eps;
      expect(Math.abs(rightSlope - leftSlope)).toBeLessThan(1e-4);
    }

    // Above knee matches -(1 - 1/R) * (L - T)
    expect(computeSoftKneeGainReductionDb(-12, params)).toBeCloseTo(-(1 - 1 / 4) * 12, 12);
  });
});

describe("SoftKneeDucker envelope dynamics", () => {
  it("tracks 15 ms attack (1 - 1/e) and 250 ms release (1/e) step responses", () => {
    const ducker = new SoftKneeDucker({ ...BASE_PARAMS, lookaheadMs: 0 }, DEFAULT_SAMPLE_RATE_HZ);
    const attackFrames = Math.round(DEFAULT_SAMPLE_RATE_HZ * 0.015);
    const releaseFrames = Math.round(DEFAULT_SAMPLE_RATE_HZ * 0.25);

    const stepUp = new Float32Array(attackFrames).fill(1);
    ducker.advanceEnvelopeOnly(stepUp, stepUp, attackFrames);
    expect(ducker.envelopeLin).toBeCloseTo(1 - Math.exp(-1), 3);

    const settleFrames = DEFAULT_SAMPLE_RATE_HZ;
    const hold = new Float32Array(settleFrames).fill(1);
    ducker.advanceEnvelopeOnly(hold, hold, settleFrames);
    expect(ducker.envelopeLin).toBeGreaterThan(0.98);

    const peakBeforeRelease = ducker.envelopeLin;
    const stepDown = new Float32Array(releaseFrames);
    ducker.advanceEnvelopeOnly(stepDown, stepDown, releaseFrames);
    expect(ducker.envelopeLin).toBeCloseTo(peakBeforeRelease * Math.exp(-1), 3);
  });

  it("resists AC zero-crossing bias via linear-domain peak smoothing", () => {
    const sampleRateHz = DEFAULT_SAMPLE_RATE_HZ;
    const durationFrames = sampleRateHz; // 1 s = 100 full cycles at 100 Hz
    const sine = new Float32Array(durationFrames);
    fillSine(sine, 100, sampleRateHz, 1);
    const dc = new Float32Array(durationFrames).fill(1);

    const sineDucker = new SoftKneeDucker({ ...BASE_PARAMS, lookaheadMs: 0 }, sampleRateHz);
    const dcDucker = new SoftKneeDucker({ ...BASE_PARAMS, lookaheadMs: 0 }, sampleRateHz);
    sineDucker.advanceEnvelopeOnly(sine, sine, durationFrames);
    dcDucker.advanceEnvelopeOnly(dc, dc, durationFrames);

    // Full-wave rectified 100 Hz sine averages 2/pi (~0.637); linear peak follower stays near peak.
    expect(sineDucker.envelopeLin).toBeGreaterThan(0.9 * dcDucker.envelopeLin);
  });

  it("bypasses music attenuation when ratio === 1 while still updating envelopeLin", () => {
    const ducker = new SoftKneeDucker({ ...BASE_PARAMS, ratio: 1 }, DEFAULT_SAMPLE_RATE_HZ);
    const frameCount = 1024;
    const sidechain = new Float32Array(frameCount + ducker.lookaheadFrames).fill(0.8);
    const musicLeft = new Float32Array(frameCount).fill(0.5);
    const musicRight = new Float32Array(frameCount).fill(-0.25);

    ducker.applyDuckingInPlace({
      musicLeft,
      musicRight,
      sidechainLeft: sidechain,
      sidechainRight: sidechain,
      frameCount,
    });

    expect(musicLeft[0]).toBe(0.5);
    expect(musicRight[frameCount - 1]).toBe(-0.25);
    expect(ducker.envelopeLin).toBeGreaterThan(0);
  });
});

describe("SoftKneeDucker chunk continuity and sanitization", () => {
  it("matches single-pass output (< 1e-6) across 3 s chunks with EOF zero-pad and reset()", () => {
    const sampleRateHz = DEFAULT_SAMPLE_RATE_HZ;
    const chunkFrames = 3 * sampleRateHz; // 144,000 frames
    const totalFrames = 3 * chunkFrames;
    const duckerSingle = new SoftKneeDucker(BASE_PARAMS, sampleRateHz);
    const lookahead = duckerSingle.lookaheadFrames;

    const fullScLeft = new Float32Array(totalFrames + lookahead);
    const fullScRight = new Float32Array(totalFrames + lookahead);
    for (let i = chunkFrames / 2; i < 2 * chunkFrames; i += 1) {
      const sample = 0.6 * Math.sin((2 * Math.PI * 220 * i) / sampleRateHz);
      fullScLeft[i] = sample;
      fullScRight[i] = sample * 0.5;
    }
    const singleMusicL = new Float32Array(totalFrames).fill(0.4);
    const singleMusicR = new Float32Array(totalFrames).fill(0.3);

    duckerSingle.applyDuckingInPlace({
      musicLeft: singleMusicL,
      musicRight: singleMusicR,
      sidechainLeft: fullScLeft,
      sidechainRight: fullScRight,
      frameCount: totalFrames,
    });

    const duckerChunked = new SoftKneeDucker(BASE_PARAMS, sampleRateHz);
    const chunkedMusicL = new Float32Array(totalFrames).fill(0.4);
    const chunkedMusicR = new Float32Array(totalFrames).fill(0.3);
    const scWinL = new Float32Array(chunkFrames + lookahead);
    const scWinR = new Float32Array(chunkFrames + lookahead);

    for (let c = 0; c < 3; c += 1) {
      const start = c * chunkFrames;
      scWinL.fill(0);
      scWinR.fill(0);
      scWinL.set(
        fullScLeft.subarray(start, Math.min(start + chunkFrames + lookahead, totalFrames)),
      );
      scWinR.set(
        fullScRight.subarray(start, Math.min(start + chunkFrames + lookahead, totalFrames)),
      );
      duckerChunked.applyDuckingInPlace({
        musicLeft: chunkedMusicL.subarray(start, start + chunkFrames),
        musicRight: chunkedMusicR.subarray(start, start + chunkFrames),
        sidechainLeft: scWinL,
        sidechainRight: scWinR,
        frameCount: chunkFrames,
      });
    }

    expect(maxAbsDiff(singleMusicL, chunkedMusicL)).toBeLessThan(1e-6);
    expect(maxAbsDiff(singleMusicR, chunkedMusicR)).toBeLessThan(1e-6);
    expect(duckerChunked.envelopeLin).toBeCloseTo(duckerSingle.envelopeLin, 12);

    // reset() restores cold state and reproduces single-pass identically
    duckerChunked.reset();
    expect(duckerChunked.envelopeLin).toBe(0);
    const replayL = new Float32Array(totalFrames).fill(0.4);
    const replayR = new Float32Array(totalFrames).fill(0.3);
    duckerChunked.applyDuckingInPlace({
      musicLeft: replayL,
      musicRight: replayR,
      sidechainLeft: fullScLeft,
      sidechainRight: fullScRight,
      frameCount: totalFrames,
    });
    expect(maxAbsDiff(singleMusicL, replayL)).toBe(0);
    expect(maxAbsDiff(singleMusicR, replayR)).toBe(0);
  });

  it("warms envelope via advanceEnvelopeOnly identically to applyDuckingInPlace", () => {
    const frameCount = 4096;
    const warmDucker = new SoftKneeDucker(BASE_PARAMS, DEFAULT_SAMPLE_RATE_HZ);
    const refDucker = new SoftKneeDucker(BASE_PARAMS, DEFAULT_SAMPLE_RATE_HZ);
    const sc = new Float32Array(frameCount + warmDucker.lookaheadFrames).fill(0.7);
    const scratchL = new Float32Array(frameCount);
    const scratchR = new Float32Array(frameCount);

    warmDucker.advanceEnvelopeOnly(sc, sc, frameCount);
    refDucker.applyDuckingInPlace({
      musicLeft: scratchL,
      musicRight: scratchR,
      sidechainLeft: sc,
      sidechainRight: sc,
      frameCount,
    });

    expect(warmDucker.envelopeLin).toBe(refDucker.envelopeLin);
  });

  it("sanitizes NaN and Infinity sidechain samples without poisoning envelope or muting audio", () => {
    const ducker = new SoftKneeDucker({ ...BASE_PARAMS, lookaheadMs: 0 }, DEFAULT_SAMPLE_RATE_HZ);
    const frameCount = 2048;
    const scLeft = new Float32Array(frameCount).fill(0.5);
    const scRight = new Float32Array(frameCount).fill(0.5);
    scLeft[100] = Number.NaN;
    scRight[200] = Number.POSITIVE_INFINITY;
    scLeft[300] = Number.NEGATIVE_INFINITY;
    scRight[300] = Number.NaN;

    const musicLeft = new Float32Array(frameCount).fill(0.5);
    const musicRight = new Float32Array(frameCount).fill(0.5);

    ducker.applyDuckingInPlace({
      musicLeft,
      musicRight,
      sidechainLeft: scLeft,
      sidechainRight: scRight,
      frameCount,
    });

    expect(Number.isFinite(ducker.envelopeLin)).toBe(true);
    expect(ducker.envelopeLin).toBeGreaterThan(0.3);
    for (let i = 0; i < frameCount; i += 1) {
      const leftSample = musicLeft[i] ?? Number.NaN;
      const rightSample = musicRight[i] ?? Number.NaN;
      expect(Number.isFinite(leftSample)).toBe(true);
      expect(Number.isFinite(rightSample)).toBe(true);
      expect(Math.abs(leftSample)).toBeGreaterThan(ENVELOPE_EPSILON);
    }
  });
});

describe("SoftKneeDucker validation and bounds checks", () => {
  it("throws RangeError on invalid constructor parameters", () => {
    expect(() => new SoftKneeDucker(BASE_PARAMS, 0)).toThrow(RangeError);
    expect(() => new SoftKneeDucker(BASE_PARAMS, Number.NaN)).toThrow(RangeError);
    expect(() => new SoftKneeDucker({ ...BASE_PARAMS, thresholdDb: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() => new SoftKneeDucker({ ...BASE_PARAMS, ratio: 0.5 })).toThrow(RangeError);
    expect(() => new SoftKneeDucker({ ...BASE_PARAMS, kneeWidthDb: -1 })).toThrow(RangeError);
    expect(() => new SoftKneeDucker({ ...BASE_PARAMS, lookaheadMs: -1 })).toThrow(RangeError);
    expect(() => new SoftKneeDucker({ ...BASE_PARAMS, attackMs: -1 })).toThrow(RangeError);
    expect(() => new SoftKneeDucker({ ...BASE_PARAMS, releaseMs: -1 })).toThrow(RangeError);
  });

  it("throws RangeError on invalid frameCount or undersized sidechain/music buffers", () => {
    const ducker = new SoftKneeDucker(BASE_PARAMS, DEFAULT_SAMPLE_RATE_HZ);
    const frameCount = 100;
    const minScLen = frameCount + ducker.lookaheadFrames;
    const validSc = new Float32Array(minScLen);
    const shortSc = new Float32Array(minScLen - 1);
    const validMusic = new Float32Array(frameCount);
    const shortMusic = new Float32Array(frameCount - 1);

    expect(() => ducker.advanceEnvelopeOnly(validSc, validSc, -1)).toThrow(RangeError);
    expect(() => ducker.advanceEnvelopeOnly(validSc, validSc, 1.5)).toThrow(RangeError);
    expect(() => ducker.advanceEnvelopeOnly(shortSc, validSc, frameCount)).toThrow(RangeError);
    expect(() => ducker.advanceEnvelopeOnly(validSc, shortSc, frameCount)).toThrow(RangeError);

    expect(() =>
      ducker.applyDuckingInPlace({
        musicLeft: validMusic,
        musicRight: validMusic,
        sidechainLeft: shortSc,
        sidechainRight: validSc,
        frameCount,
      }),
    ).toThrow(RangeError);
    expect(() =>
      ducker.applyDuckingInPlace({
        musicLeft: validMusic,
        musicRight: validMusic,
        sidechainLeft: validSc,
        sidechainRight: shortSc,
        frameCount,
      }),
    ).toThrow(RangeError);
    expect(() =>
      ducker.applyDuckingInPlace({
        musicLeft: shortMusic,
        musicRight: validMusic,
        sidechainLeft: validSc,
        sidechainRight: validSc,
        frameCount,
      }),
    ).toThrow(RangeError);
    expect(() =>
      ducker.applyDuckingInPlace({
        musicLeft: validMusic,
        musicRight: shortMusic,
        sidechainLeft: validSc,
        sidechainRight: validSc,
        frameCount,
      }),
    ).toThrow(RangeError);
  });
});
