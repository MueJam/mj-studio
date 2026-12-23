import { describe, expect, it } from "vitest";
import {
  Bs1770LoudnessMeter,
  computeMasteringPlan,
  createKWeightingCoeffs,
} from "../../src/export/bs1770";
import { DEFAULT_SAMPLE_RATE_HZ, ExportError } from "../../src/export/types";

function generateStereoSine(
  sampleRateHz: number,
  freqHz: number,
  durationSec: number,
  dbfs: number,
): { readonly left: Float32Array; readonly right: Float32Array; readonly frameCount: number } {
  const frameCount = Math.round(sampleRateHz * durationSec);
  const amp = 10 ** (dbfs / 20);
  const left = new Float32Array(frameCount);
  const right = new Float32Array(frameCount);
  const omega = (2 * Math.PI * freqHz) / sampleRateHz;
  for (let i = 0; i < frameCount; i += 1) {
    const s = amp * Math.sin(omega * i);
    left[i] = s;
    right[i] = s;
  }
  return { left, right, frameCount };
}

function feedInChunks(
  meter: Bs1770LoudnessMeter,
  left: Float32Array,
  right: Float32Array,
  chunkFrames: number,
): void {
  for (let offset = 0; offset < left.length; offset += chunkFrames) {
    const count = Math.min(chunkFrames, left.length - offset);
    meter.processStereoChunk(
      left.subarray(offset, offset + count),
      right.subarray(offset, offset + count),
      count,
    );
  }
}

describe("ITU-R BS.1770-4 loudness meter and mastering plan", () => {
  it("measures 48 kHz 997 Hz -20 dBFS stereo sine within ITU-R BS.1770-4 reference tolerance", () => {
    const sig = generateStereoSine(DEFAULT_SAMPLE_RATE_HZ, 997, 5, -20.0);
    const meter = new Bs1770LoudnessMeter(DEFAULT_SAMPLE_RATE_HZ);
    feedInChunks(meter, sig.left, sig.right, 4_096);
    const res = meter.finalize();

    expect(res.normalizationSkipped).toBe(false);
    expect(res.integratedLufs).not.toBeNull();
    expect(res.integratedLufs ?? 0).toBeGreaterThanOrEqual(-20.15);
    expect(res.integratedLufs ?? 0).toBeLessThanOrEqual(-19.85);
    expect(res.gatedBlockCount).toBeGreaterThan(40);
  });

  it("matches 48 kHz within +-0.25 LU at 44.1 kHz using bilinear K-weighting coeffs", () => {
    const coeffs = createKWeightingCoeffs(44_100);
    expect(Number.isFinite(coeffs.pre.b0)).toBe(true);
    expect(Number.isFinite(coeffs.rlb.a1)).toBe(true);

    const sig = generateStereoSine(44_100, 997, 5, -20.0);
    const meter = new Bs1770LoudnessMeter(44_100);
    feedInChunks(meter, sig.left, sig.right, 2_048);
    const res = meter.finalize();

    expect(res.normalizationSkipped).toBe(false);
    expect(res.integratedLufs ?? 0).toBeGreaterThanOrEqual(-20.25);
    expect(res.integratedLufs ?? 0).toBeLessThanOrEqual(-19.75);
  });

  it("skips normalization cleanly on all-silence, sub-70 LKFS noise, and <400 ms clips", () => {
    const zeroMeter = new Bs1770LoudnessMeter(DEFAULT_SAMPLE_RATE_HZ);
    const zeros = new Float32Array(DEFAULT_SAMPLE_RATE_HZ * 2);
    zeroMeter.processStereoChunk(zeros, zeros, zeros.length);
    expect(zeroMeter.finalize()).toMatchObject({
      normalizationSkipped: true,
      integratedLufs: null,
      gatedBlockCount: 0,
    });

    const quiet = generateStereoSine(DEFAULT_SAMPLE_RATE_HZ, 997, 2, -80.0);
    const quietMeter = new Bs1770LoudnessMeter(DEFAULT_SAMPLE_RATE_HZ);
    quietMeter.processStereoChunk(quiet.left, quiet.right, quiet.frameCount);
    expect(quietMeter.finalize()).toMatchObject({
      normalizationSkipped: true,
      integratedLufs: null,
      gatedBlockCount: 0,
    });

    // < 400 ms clip yields totalBlocks === 0 without NaN.
    const shortSig = generateStereoSine(DEFAULT_SAMPLE_RATE_HZ, 997, 0.25, -14.0);
    const shortMeter = new Bs1770LoudnessMeter(DEFAULT_SAMPLE_RATE_HZ);
    shortMeter.processStereoChunk(shortSig.left, shortSig.right, shortSig.frameCount);
    expect(shortMeter.finalize()).toMatchObject({
      normalizationSkipped: true,
      integratedLufs: null,
      totalBlocks: 0,
      gatedBlockCount: 0,
    });
  });

  it("applies -10 LU relative gate so a quiet tail does not drag integrated loudness down", () => {
    const loud = generateStereoSine(DEFAULT_SAMPLE_RATE_HZ, 997, 3, -14.0);
    const tail = generateStereoSine(DEFAULT_SAMPLE_RATE_HZ, 997, 3, -35.0);
    const meter = new Bs1770LoudnessMeter(DEFAULT_SAMPLE_RATE_HZ);
    feedInChunks(meter, loud.left, loud.right, 4_800);
    feedInChunks(meter, tail.left, tail.right, 4_800);
    const res = meter.finalize();

    expect(res.normalizationSkipped).toBe(false);
    expect(res.integratedLufs ?? 0).toBeGreaterThanOrEqual(-14.25);
    expect(res.integratedLufs ?? 0).toBeLessThanOrEqual(-13.75);
    expect(res.gatedBlockCount).toBeLessThan(res.absoluteBlockCount);
  });

  it("caps makeup gain before >3 dB transient crushing and handles -Infinity true peak cleanly", () => {
    const base = {
      absoluteBlockCount: 10,
      gatedBlockCount: 10,
      totalBlocks: 10,
      normalizationSkipped: false,
    };

    const normal = computeMasteringPlan({ ...base, integratedLufs: -18 }, -6);
    expect(normal.makeupGainDb).toBeCloseTo(4.0, 6);
    expect(normal.peakCapped).toBe(false);

    const highCrest = computeMasteringPlan({ ...base, integratedLufs: -26 }, -2);
    expect(highCrest.desiredGainDb).toBeCloseTo(12.0, 6);
    // Accounts for 0.10 dB internal limiter safety margin so actual peak reduction stays <= 3.0 dB.
    expect(highCrest.makeupGainDb).toBeCloseTo(3.9, 6);
    expect(highCrest.peakCapped).toBe(true);

    const tooLoud = computeMasteringPlan({ ...base, integratedLufs: -10 }, -0.5);
    expect(tooLoud.makeupGainDb).toBeCloseTo(-4.0, 6);
    expect(tooLoud.peakCapped).toBe(false);

    const silent = computeMasteringPlan(
      { ...base, integratedLufs: null, normalizationSkipped: true, gatedBlockCount: 0 },
      Number.NEGATIVE_INFINITY,
    );
    expect(silent.makeupGainDb).toBe(0);
    expect(silent.makeupGainLinear).toBe(1);
    expect(Number.isFinite(silent.makeupGainLinear)).toBe(true);

    const finiteWithNegInfPeak = computeMasteringPlan({ ...base, integratedLufs: -20 }, -Infinity);
    expect(finiteWithNegInfPeak.makeupGainDb).toBeCloseTo(6.0, 6);
    expect(Number.isFinite(finiteWithNegInfPeak.makeupGainLinear)).toBe(true);
  });

  it("fails loudly on sampleRateHz < 8000 and non-finite input samples", () => {
    expect(() => createKWeightingCoeffs(4_000)).toThrow(ExportError);
    expect(() => createKWeightingCoeffs(Number.NaN)).toThrow(ExportError);

    const meter = new Bs1770LoudnessMeter(DEFAULT_SAMPLE_RATE_HZ);
    const bad = new Float32Array([0.1, Number.NaN, 0.2]);
    const ok = new Float32Array([0.1, 0.1, 0.1]);
    expect(() => meter.processStereoChunk(bad, ok, 3)).toThrow(ExportError);
  });
});
