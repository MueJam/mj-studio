import { describe, expect, it } from "vitest";
import { WsolaTimeStretcher } from "../../src/playback/wsola-stretch";

const SAMPLE_RATE = 48_000;

function makeStereoSine(
  frames: number,
  freqHz: number,
  rightPhaseOffsetRad = 0,
): { readonly left: Float32Array; readonly right: Float32Array } {
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const omega = (2 * Math.PI * freqHz) / SAMPLE_RATE;
  for (let i = 0; i < frames; i += 1) {
    left[i] = Math.sin(omega * i);
    right[i] = Math.sin(omega * i + rightPhaseOffsetRad);
  }
  return { left, right };
}

function estimateFreqHzZeroCrossings(samples: Float32Array, start: number, count: number): number {
  let crossings = 0;
  for (let i = start + 1; i < start + count; i += 1) {
    const prev = samples[i - 1] ?? 0;
    const cur = samples[i] ?? 0;
    if (prev <= 0 && cur > 0) crossings += 1;
  }
  return (crossings * SAMPLE_RATE) / count;
}

function assertFiniteRange(buf: Float32Array, count: number): void {
  for (let i = 0; i < count; i += 1) {
    expect(Number.isFinite(buf[i] ?? Number.NaN)).toBe(true);
  }
}

describe("WsolaTimeStretcher (stereo-linked periodic-Hann OLA)", () => {
  it("bypasses bit-exactly at 1.0x speed and validates audible speed bounds", () => {
    const stretcher = new WsolaTimeStretcher(1.0);
    const src = makeStereoSine(2_048, 440);
    const outL = new Float32Array(2_048);
    const outR = new Float32Array(2_048);
    const res = stretcher.process(src.left, src.right, 2_048, outL, outR);
    expect(res.consumedInputFrames).toBe(2_048);
    expect(res.producedOutputFrames).toBe(2_048);
    expect(outL).toEqual(src.left);
    expect(outR).toEqual(src.right);

    expect(() => stretcher.setConstantSpeed(0)).toThrow(RangeError);
    expect(() => stretcher.setConstantSpeed(Number.NaN)).toThrow(RangeError);
    expect(() => stretcher.setConstantSpeed(0.0625)).toThrow(RangeError);
    expect(() => stretcher.setConstantSpeed(32)).toThrow(RangeError);
  });

  it("preserves 440 Hz pitch (+-1.5%) and duration ratio across 0.5x, 1.25x, 2.0x, and 4.0x", () => {
    for (const speed of [0.5, 1.25, 2.0, 4.0]) {
      const stretcher = new WsolaTimeStretcher(speed);
      const inFrames = 48_000;
      const src = makeStereoSine(inFrames, 440, 0.35);
      const maxOut = Math.ceil(inFrames / speed) + 4_096;
      const outL = new Float32Array(maxOut);
      const outR = new Float32Array(maxOut);

      const res = stretcher.process(src.left, src.right, inFrames, outL, outR);
      expect(res.consumedInputFrames).toBeGreaterThan(inFrames * 0.85);
      const effectiveConsumed = res.consumedInputFrames - res.bufferedInputFrames;
      const expectedOut = effectiveConsumed / speed;
      expect(Math.abs(res.producedOutputFrames - expectedOut)).toBeLessThanOrEqual(1_024);

      // Measure interior fundamental frequency (skip first/last transient hop).
      const measStart = 2_048;
      const measLen = Math.min(20_000, res.producedOutputFrames - 4_096);
      const fL = estimateFreqHzZeroCrossings(outL, measStart, measLen);
      const fR = estimateFreqHzZeroCrossings(outR, measStart, measLen);
      expect(Math.abs(fL - 440) / 440).toBeLessThan(0.015);
      expect(Math.abs(fR - 440) / 440).toBeLessThan(0.015);
    }
  });

  it("locks L/R splice offsets identically and handles silence/16x/reset without NaN", () => {
    const stretcher = new WsolaTimeStretcher(2.0);
    const identical = makeStereoSine(16_384, 440, 0);
    const outL = new Float32Array(12_000);
    const outR = new Float32Array(12_000);
    const res = stretcher.process(identical.left, identical.right, 16_384, outL, outR);
    expect(res.producedOutputFrames).toBeGreaterThan(4_000);
    for (let i = 0; i < res.producedOutputFrames; i += 1) {
      expect(outL[i]).toBe(outR[i]);
    }

    // Silent input emits finite zeros (no division-by-zero NaN).
    stretcher.reset();
    const zeroIn = new Float32Array(12_000);
    const resZero = stretcher.process(zeroIn, zeroIn, 12_000, outL, outR);
    for (let i = 0; i < resZero.producedOutputFrames; i += 1) {
      expect(Number.isFinite(outL[i] ?? Number.NaN)).toBe(true);
      expect(outL[i]).toBe(0);
    }

    // Asymmetric stereo input verifies shared mid-channel correlation produces finite output.
    stretcher.setConstantSpeed(2.0);
    const asymL = new Float32Array(16_384);
    const asymR = new Float32Array(16_384);
    for (let i = 0; i < 16_384; i += 1) {
      const sampleL = Math.sin((2 * Math.PI * 440 * i) / SAMPLE_RATE);
      asymL[i] = sampleL;
      asymR[i] = 0.25 * sampleL + 0.75 * Math.sin((2 * Math.PI * 660 * i) / SAMPLE_RATE);
    }
    const resAsym = stretcher.process(asymL, asymR, 16_384, outL, outR);
    expect(resAsym.producedOutputFrames).toBeGreaterThan(4_000);
    assertFiniteRange(outL, resAsym.producedOutputFrames);
    assertFiniteRange(outR, resAsym.producedOutputFrames);

    // 16x speed consumes safely inside bounded internal buffer without overflowing.
    stretcher.setConstantSpeed(16.0);
    const fastIn = makeStereoSine(24_000, 440);
    const fastOutL = new Float32Array(4_096);
    const fastOutR = new Float32Array(4_096);
    const resFast = stretcher.process(fastIn.left, fastIn.right, 24_000, fastOutL, fastOutR);
    expect(resFast.producedOutputFrames).toBeGreaterThan(512);
    expect(resFast.consumedInputFrames).toBeGreaterThan(0);
  });
});
