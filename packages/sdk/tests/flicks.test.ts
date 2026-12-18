import { describe, expect, it } from "vitest";
import {
  addFlicks,
  assetSha256,
  clipId,
  credits,
  durationFlicks,
  FLICKS_PER_SECOND,
  flicks,
  flicksToSeconds,
  frameIndexToFlicks,
  generateIntentId,
  MAX_FLICKS_INT53,
  MIN_FLICKS_INT53,
  msToFlicks,
  nonNegativeFlicks,
  revisionNumber,
  secondsToFlicks,
  subFlicks,
  trackId,
  transactionId,
} from "../src/flicks";

describe("FLICKS_PER_SECOND exact integer divisibility (SRS Eq. 1)", () => {
  it("matches Meta Flicks constant and divides integer frame rates exactly", () => {
    expect(FLICKS_PER_SECOND).toBe(705_600_000);
    for (const fps of [24, 25, 30, 60, 120]) {
      expect(FLICKS_PER_SECOND % fps).toBe(0);
      expect(frameIndexToFlicks(1, fps, 1)).toBe(flicks(FLICKS_PER_SECOND / fps));
      expect(frameIndexToFlicks(fps, fps, 1)).toBe(flicks(FLICKS_PER_SECOND));
    }
  });

  it("divides NTSC drop/fractional rates exactly (23.976, 29.97, 59.94)", () => {
    const ntscRates: readonly [number, number][] = [
      [24_000, 1_001],
      [30_000, 1_001],
      [60_000, 1_001],
    ];
    for (const [fpsNum, fpsDen] of ntscRates) {
      expect((FLICKS_PER_SECOND * fpsDen) % fpsNum).toBe(0);
      const exactOneFrame = (FLICKS_PER_SECOND * fpsDen) / fpsNum;
      expect(frameIndexToFlicks(1, fpsNum, fpsDen)).toBe(flicks(exactOneFrame));
    }
  });

  it("divides audio sample rates (44.1/48/96/192 kHz) and 90 kHz MPEG-TS exactly", () => {
    for (const rateHz of [44_100, 48_000, 96_000, 192_000, 90_000]) {
      expect(FLICKS_PER_SECOND % rateHz).toBe(0);
      expect(frameIndexToFlicks(1, rateHz, 1)).toBe(flicks(FLICKS_PER_SECOND / rateHz));
    }
  });
});

describe("Flicks domain constructors and -0 normalization", () => {
  it("enforces strict domains for flicks, nonNegativeFlicks, and durationFlicks", () => {
    expect(flicks(-42)).toBe(-42 as ReturnType<typeof flicks>);
    expect(Object.is(flicks(-0), 0)).toBe(true);
    expect(Object.is(nonNegativeFlicks(-0), 0)).toBe(true);
    expect(nonNegativeFlicks(0)).toBe(0 as ReturnType<typeof nonNegativeFlicks>);
    expect(() => nonNegativeFlicks(-1)).toThrow(RangeError);
    expect(durationFlicks(1)).toBe(1 as ReturnType<typeof durationFlicks>);
    expect(() => durationFlicks(0)).toThrow(RangeError);
    expect(() => durationFlicks(-5)).toThrow(RangeError);
  });

  it("rejects non-finite, fractional, and unsafe integers", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5]) {
      expect(() => flicks(bad)).toThrow(RangeError);
      expect(() => nonNegativeFlicks(bad)).toThrow(RangeError);
      expect(() => durationFlicks(bad)).toThrow(RangeError);
    }
    expect(() => flicks(MAX_FLICKS_INT53 + 1)).toThrow(RangeError);
    expect(() => flicks(MIN_FLICKS_INT53 - 1)).toThrow(RangeError);
  });
});

describe("secondsToFlicks, flicksToSeconds, msToFlicks, frameIndexToFlicks", () => {
  it("preserves exactness on large timestamps and round-trips seconds", () => {
    const tenHours = 36_000;
    const f = secondsToFlicks(tenHours + 0.5);
    expect(f).toBe(flicks(36_000 * FLICKS_PER_SECOND + FLICKS_PER_SECOND / 2));
    expect(flicksToSeconds(f)).toBe(36_000.5);
    expect(Object.is(secondsToFlicks(-0), 0)).toBe(true);
    expect(secondsToFlicks(-2.25)).toBe(flicks(-Math.round(2.25 * FLICKS_PER_SECOND)));
  });

  it("rejects NaN, Infinity, and int53 overflow on conversions", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => secondsToFlicks(bad)).toThrow(RangeError);
      expect(() => msToFlicks(bad)).toThrow(RangeError);
    }
    expect(() => secondsToFlicks(150 * 86_400)).toThrow(RangeError);
    expect(() => msToFlicks(150 * 86_400 * 1_000)).toThrow(RangeError);
    expect(msToFlicks(250)).toBe(flicks(FLICKS_PER_SECOND / 4));
    expect(msToFlicks(-100)).toBe(flicks(-FLICKS_PER_SECOND / 10));
  });

  it("supports signed frame indices and rejects non-positive frame rates", () => {
    expect(frameIndexToFlicks(-24, 24, 1)).toBe(flicks(-FLICKS_PER_SECOND));
    expect(Object.is(frameIndexToFlicks(0, 24, 1), 0)).toBe(true);
    expect(() => frameIndexToFlicks(1, 0, 1)).toThrow(RangeError);
    expect(() => frameIndexToFlicks(1, -24, 1)).toThrow(RangeError);
    expect(() => frameIndexToFlicks(1, 24, 0)).toThrow(RangeError);
    expect(() => frameIndexToFlicks(1, 24, -1)).toThrow(RangeError);
    expect(() => frameIndexToFlicks(MAX_FLICKS_INT53, 1, 1)).toThrow(RangeError);
  });
});

describe("addFlicks / subFlicks overflow guards", () => {
  it("performs exact signed arithmetic and throws on int53 overflow", () => {
    expect(addFlicks(flicks(10), flicks(-10))).toBe(flicks(0));
    expect(Object.is(addFlicks(flicks(-0), flicks(0)), 0)).toBe(true);
    expect(subFlicks(flicks(5), flicks(12))).toBe(flicks(-7));
    expect(() => addFlicks(flicks(MAX_FLICKS_INT53), flicks(1))).toThrow(RangeError);
    expect(() => addFlicks(flicks(MIN_FLICKS_INT53), flicks(-1))).toThrow(RangeError);
    expect(() => subFlicks(flicks(MIN_FLICKS_INT53), flicks(1))).toThrow(RangeError);
    expect(() => subFlicks(flicks(MAX_FLICKS_INT53), flicks(-1))).toThrow(RangeError);
  });
});

describe("Branded ID, digest, revision, and credit validators", () => {
  it("accepts valid 64-char lowercase hex SHA-256 and rejects malformed digests", () => {
    const valid = "a".repeat(64);
    expect(assetSha256(valid)).toBe(valid as ReturnType<typeof assetSha256>);
    expect(() => assetSha256("A".repeat(64))).toThrow(RangeError);
    expect(() => assetSha256("a".repeat(63))).toThrow(RangeError);
    expect(() => assetSha256("a".repeat(65))).toThrow(RangeError);
    expect(() => assetSha256("g".repeat(64))).toThrow(RangeError);
  });

  it("rejects empty, whitespace-only, and >128-char IDs across all ID brands", () => {
    const builders = [clipId, trackId, transactionId, generateIntentId] as const;
    for (const build of builders) {
      expect(build("ok-id_1")).toBe("ok-id_1" as ReturnType<typeof build>);
      expect(build("x".repeat(128))).toBe("x".repeat(128) as ReturnType<typeof build>);
      expect(() => build("")).toThrow(RangeError);
      expect(() => build("   \t\n")).toThrow(RangeError);
      expect(() => build("x".repeat(129))).toThrow(RangeError);
    }
  });

  it("validates non-negative revisionNumber and credits", () => {
    expect(revisionNumber(0)).toBe(0 as ReturnType<typeof revisionNumber>);
    expect(Object.is(revisionNumber(-0), 0)).toBe(true);
    expect(() => revisionNumber(-1)).toThrow(RangeError);
    expect(credits(0)).toBe(0 as ReturnType<typeof credits>);
    expect(Object.is(credits(-0), 0)).toBe(true);
    expect(() => credits(-1)).toThrow(RangeError);
    expect(() => credits(1.2)).toThrow(RangeError);
  });
});
