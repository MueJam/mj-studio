import { describe, expect, it } from "vitest";
import {
  computePreviewReleaseAlpha,
  SamplePeakPreviewLimiter,
  sanitizeSample,
} from "../../../src/audio/worklet/sample-peak-limiter";
import {
  DEFAULT_LIMITER_CEILING_LINEAR,
  DEFAULT_LIMITER_RELEASE_MS,
  DEFAULT_SAMPLE_RATE_HZ,
} from "../../../src/audio/worklet/types";

describe("sample-peak-limiter", () => {
  it("computes the 1-pole release coefficient exp(-1 / (fs * tau))", () => {
    const sampleRateHz = DEFAULT_SAMPLE_RATE_HZ;
    const releaseMs = DEFAULT_LIMITER_RELEASE_MS;
    const expectedAlpha = Math.exp(-1 / (sampleRateHz * (releaseMs / 1000)));
    expect(computePreviewReleaseAlpha(sampleRateHz, releaseMs)).toBeCloseTo(expectedAlpha, 12);
    expect(computePreviewReleaseAlpha(sampleRateHz)).toBeCloseTo(expectedAlpha, 12);
    expect(computePreviewReleaseAlpha(sampleRateHz, 0)).toBe(0);
  });

  it("rejects invalid sampleRateHz or negative/non-finite releaseMs", () => {
    expect(() => computePreviewReleaseAlpha(0, 80)).toThrow(RangeError);
    expect(() => computePreviewReleaseAlpha(Number.NaN, 80)).toThrow(RangeError);
    expect(() => computePreviewReleaseAlpha(48_000, -1)).toThrow(RangeError);
    expect(() => computePreviewReleaseAlpha(48_000, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("sanitizes NaN and Infinity samples to zero", () => {
    expect(sanitizeSample(0.25)).toBe(0.25);
    expect(sanitizeSample(-0.5)).toBe(-0.5);
    expect(sanitizeSample(Number.NaN)).toBe(0);
    expect(sanitizeSample(Number.POSITIVE_INFINITY)).toBe(0);
    expect(sanitizeSample(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it("applies instant sample-0 attack on a +12 dBFS step spike and clamps strictly to ceiling", () => {
    const limiter = new SamplePeakPreviewLimiter(DEFAULT_SAMPLE_RATE_HZ, 80);
    const ceilingLinear = DEFAULT_LIMITER_CEILING_LINEAR;
    const spikeLinear = 10 ** (12 / 20); // ~3.981 (+12 dBFS)

    for (let sampleIdx = 0; sampleIdx < 64; sampleIdx++) {
      const gainLinear = limiter.applyStereoFrame(spikeLinear, -spikeLinear, 1, ceilingLinear);
      expect(gainLinear).toBeLessThanOrEqual(ceilingLinear / spikeLinear + 1e-12);
      expect(Math.abs(limiter.outLeft)).toBeLessThanOrEqual(ceilingLinear);
      expect(Math.abs(limiter.outRight)).toBeLessThanOrEqual(ceilingLinear);
    }

    // Verify sample-0 clamped right at ceiling (instant attack, not delayed by smoothing).
    limiter.reset();
    limiter.applyStereoFrame(spikeLinear, 0.1, 1, ceilingLinear);
    expect(limiter.outLeft).toBeCloseTo(ceilingLinear, 12);
    expect(limiter.currentGainLinear).toBeCloseTo(ceilingLinear / spikeLinear, 12);
  });

  it("recovers smoothly via 1-pole release after transient subsides", () => {
    const releaseMs = 50;
    const limiter = new SamplePeakPreviewLimiter(DEFAULT_SAMPLE_RATE_HZ, releaseMs);
    const alpha = computePreviewReleaseAlpha(DEFAULT_SAMPLE_RATE_HZ, releaseMs);
    const ceilingLinear = 0.5;
    const spikeLinear = 2.0;

    limiter.applyStereoFrame(spikeLinear, spikeLinear, 1, ceilingLinear);
    const attackedGain = limiter.currentGainLinear;
    expect(attackedGain).toBeCloseTo(0.25, 12);

    // One quiet frame: gain moves smoothly toward 1.0 by alpha.
    limiter.applyStereoFrame(0, 0, 1, ceilingLinear);
    const expectedNextGain = alpha * attackedGain + (1 - alpha) * 1;
    expect(limiter.currentGainLinear).toBeCloseTo(expectedNextGain, 12);

    // After ~5 * tau (~250 ms = 12,000 frames), gain recovers very close to 1.0.
    for (let i = 0; i < 12_000; i++) {
      limiter.applyStereoFrame(0, 0, 1, ceilingLinear);
    }
    expect(limiter.currentGainLinear).toBeGreaterThan(0.99);
    expect(limiter.currentGainLinear).toBeLessThanOrEqual(1);
  });

  it("outputs 0 cleanly without divide-by-zero when ceilingLinear <= 0", () => {
    const limiter = new SamplePeakPreviewLimiter(DEFAULT_SAMPLE_RATE_HZ, 80);

    const zeroGain = limiter.applyStereoFrame(1.0, -1.0, 2.0, 0);
    expect(zeroGain).toBe(0);
    expect(limiter.outLeft).toBe(0);
    expect(limiter.outRight).toBe(0);
    expect(Number.isFinite(limiter.currentGainLinear)).toBe(true);

    const negGain = limiter.applyStereoFrame(0.8, -0.8, 1.0, -0.5);
    expect(negGain).toBe(0);
    expect(limiter.outLeft).toBe(0);
    expect(limiter.outRight).toBe(0);
    expect(Number.isFinite(limiter.currentGainLinear)).toBe(true);
  });

  it("sanitizes NaN and Infinity inputs and overflowed gain products without poisoning envelope", () => {
    const limiter = new SamplePeakPreviewLimiter(DEFAULT_SAMPLE_RATE_HZ, 80);

    limiter.applyStereoFrame(Number.NaN, Number.POSITIVE_INFINITY, 1, 0.9);
    expect(limiter.outLeft).toBe(0);
    expect(limiter.outRight).toBe(0);
    expect(Number.isFinite(limiter.currentGainLinear)).toBe(true);
    expect(limiter.currentGainLinear).toBe(1);

    limiter.applyStereoFrame(1e308, -1e308, 1e10, 0.9);
    expect(limiter.outLeft).toBe(0);
    expect(limiter.outRight).toBe(0);
    expect(Number.isFinite(limiter.currentGainLinear)).toBe(true);

    limiter.applyStereoFrame(0.25, -0.25, Number.NaN, 0.9);
    expect(limiter.outLeft).toBe(0);
    expect(limiter.outRight).toBe(0);
    expect(Number.isFinite(limiter.currentGainLinear)).toBe(true);

    limiter.applyStereoFrame(0.25, -0.25, 1, Number.NaN);
    expect(limiter.outLeft).toBe(0);
    expect(limiter.outRight).toBe(0);
    expect(Number.isFinite(limiter.currentGainLinear)).toBe(true);
  });

  it("resets envelope gain and scratch outputs via reset()", () => {
    const limiter = new SamplePeakPreviewLimiter(DEFAULT_SAMPLE_RATE_HZ, 80);
    limiter.applyStereoFrame(4.0, -4.0, 1.0, 0.5);
    expect(limiter.currentGainLinear).toBeLessThan(1);
    expect(limiter.outLeft).not.toBe(0);

    limiter.reset();
    expect(limiter.currentGainLinear).toBe(1);
    expect(limiter.outLeft).toBe(0);
    expect(limiter.outRight).toBe(0);
  });
});
