import { describe, expect, it } from "vitest";
import {
  buildPolyphase4xCoeffs,
  FIR_GROUP_DELAY_SAMPLES,
  linearToDbtp,
  TruePeakLimiter4x,
  TruePeakMeter4x,
} from "../../src/export/true-peak-limiter";
import { DEFAULT_SAMPLE_RATE_HZ, ExportError } from "../../src/export/types";

function feedAndFlush(
  limiter: TruePeakLimiter4x,
  inLeft: Float32Array,
  inRight: Float32Array,
  chunkSizes: readonly number[],
  makeupGainLinear = 1,
): { readonly outLeft: Float32Array; readonly outRight: Float32Array } {
  const outL: number[] = [];
  const outR: number[] = [];
  const maxScratch = Math.max(limiter.lookaheadFrames + 16, ...chunkSizes);
  const sL = new Float32Array(maxScratch);
  const sR = new Float32Array(maxScratch);

  let offset = 0;
  let sizeIdx = 0;
  while (offset < inLeft.length) {
    const req = chunkSizes[sizeIdx % chunkSizes.length] ?? 256;
    sizeIdx += 1;
    const count = Math.min(req, inLeft.length - offset);
    const written = limiter.processStereoChunk(
      inLeft.subarray(offset, offset + count),
      inRight.subarray(offset, offset + count),
      sL,
      sR,
      count,
      makeupGainLinear,
    );
    for (let i = 0; i < written; i += 1) {
      outL.push(sL[i] ?? 0);
      outR.push(sR[i] ?? 0);
    }
    offset += count;
  }

  const flushed = limiter.flushInto(sL, sR);
  for (let i = 0; i < flushed; i += 1) {
    outL.push(sL[i] ?? 0);
    outR.push(sR[i] ?? 0);
  }
  return { outLeft: Float32Array.from(outL), outRight: Float32Array.from(outR) };
}

describe("4x oversampled true-peak meter and group-delay-aligned lookahead limiter", () => {
  it("normalizes every polyphase FIR phase to exact unit DC gain", () => {
    const phases = buildPolyphase4xCoeffs();
    expect(phases).toHaveLength(4);
    for (const phase of phases) {
      let sum = 0;
      for (let i = 0; i < phase.length; i += 1) sum += phase[i] ?? 0;
      expect(sum).toBeCloseTo(1.0, 12);
    }
    expect(FIR_GROUP_DELAY_SAMPLES).toBe(6);
  });

  it("detects +3.01 dB inter-sample true peak on fs/4 sine shifted by pi/4", () => {
    const n = 2_048;
    const amp = 1.0; // sample peak = 1/sqrt(2) (-3.01 dBFS) -> true peak = 1.0 (0.0 dBTP)!
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const s = amp * Math.sin((Math.PI / 2) * i + Math.PI / 4);
      left[i] = s;
      right[i] = s;
    }
    const meter = new TruePeakMeter4x();
    meter.processStereoChunk(left, right, n);
    expect(meter.getMaxPeakDbtp()).toBeGreaterThanOrEqual(-0.15);
    expect(meter.getMaxPeakDbtp()).toBeLessThanOrEqual(0.15);
  });

  it("limits hot +3 dB inter-sample torture sine and full-scale impulse strictly <= -1.0 dBTP", () => {
    const n = 4_096;
    const amp = 10 ** (3 / 20); // +3.0 dBTP true peak (0.0 dBFS sample peak)
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      left[i] = amp * Math.sin((Math.PI / 2) * i + Math.PI / 4);
      right[i] = amp * Math.sin((Math.PI / 2) * i + Math.PI / 4);
    }
    // Inject a full-scale single-sample impulse torture spike.
    left[1_000] = 1.5;
    right[1_000] = -1.5;

    const limiter = new TruePeakLimiter4x(DEFAULT_SAMPLE_RATE_HZ, { ceilingDbtp: -1.0 });
    const out = feedAndFlush(limiter, left, right, [128, 333, 1_024]);
    expect(out.outLeft.length).toBe(n);
    expect(limiter.getMaxReductionDb()).toBeGreaterThan(0);

    const postMeter = new TruePeakMeter4x();
    postMeter.processStereoChunk(out.outLeft, out.outRight, out.outLeft.length);
    expect(postMeter.getMaxPeakDbtp()).toBeLessThanOrEqual(-1.0);
  });

  it("preserves exact sample count and 0-sample timeline shift on short clips (<72 frames) and uneven chunks", () => {
    for (const len of [0, 1, 17, 71, 72, 200]) {
      const inL = new Float32Array(len);
      const inR = new Float32Array(len);
      if (len > 0) {
        const impulseIdx = Math.min(len - 1, Math.floor(len / 2));
        inL[impulseIdx] = 0.5;
        inR[impulseIdx] = 0.5;
      }
      const limiter = new TruePeakLimiter4x(DEFAULT_SAMPLE_RATE_HZ, { ceilingDbtp: -1.0 });
      const out = feedAndFlush(limiter, inL, inR, [5, 19, 64]);
      expect(out.outLeft.length).toBe(len);
      expect(out.outRight.length).toBe(len);

      if (len > 0) {
        const expectedIdx = Math.min(len - 1, Math.floor(len / 2));
        expect(out.outLeft[expectedIdx]).toBeCloseTo(0.5, 4);
      }
    }
  });

  it("returns -Infinity on digital silence and fails loudly on non-finite input", () => {
    expect(linearToDbtp(0)).toBe(Number.NEGATIVE_INFINITY);
    const meter = new TruePeakMeter4x();
    const zeros = new Float32Array(512);
    meter.processStereoChunk(zeros, zeros, 512);
    expect(meter.getMaxPeakDbtp()).toBe(Number.NEGATIVE_INFINITY);

    expect(() =>
      meter.processStereoChunk(new Float32Array([Number.NaN]), new Float32Array([0]), 1),
    ).toThrow(ExportError);

    // Output buffer bounds guards on processStereoChunk and flushInto.
    const lim = new TruePeakLimiter4x(DEFAULT_SAMPLE_RATE_HZ);
    expect(() =>
      lim.processStereoChunk(
        new Float32Array(8),
        new Float32Array(8),
        new Float32Array(4),
        new Float32Array(8),
        8,
        1,
      ),
    ).toThrow(ExportError);
    expect(() => lim.flushInto(new Float32Array(1), new Float32Array(1))).toThrow(ExportError);
  });
});
