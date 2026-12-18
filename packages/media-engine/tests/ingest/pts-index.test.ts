import { describe, expect, it } from "vitest";
import {
  buildVfrSampleIndex,
  computeMasterDisplayDimensions,
  FLICKS_PER_SECOND,
  lookupSampleAtFlicks,
  normalizeRotationDeg,
  rationalToFlicks,
  secondsToFlicks,
} from "../../src/ingest/pts-index";
import type { RawPacketDescriptor } from "../../src/ingest/types";

describe("FLICKS_PER_SECOND & timestamp conversions", () => {
  it("defines exact 705,600,000 Hz Flicks constant", () => {
    expect(FLICKS_PER_SECOND).toBe(705_600_000);
  });

  it("rejects non-finite seconds with RangeError", () => {
    expect(() => secondsToFlicks(Number.NaN)).toThrow(RangeError);
    expect(() => secondsToFlicks(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => secondsToFlicks(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });

  it("converts exact, fractional, zero, and negative pre-roll seconds", () => {
    expect(Object.is(secondsToFlicks(-0), 0)).toBe(true);
    expect(secondsToFlicks(0)).toBe(0);
    expect(secondsToFlicks(1)).toBe(705_600_000);
    expect(secondsToFlicks(0.5)).toBe(352_800_000);
    expect(secondsToFlicks(-0.04)).toBe(-28_224_000);
    expect(secondsToFlicks(-1.25)).toBe(-882_000_000);
  });

  it("prevents float precision loss on large timestamps and enforces int53 bounds", () => {
    // 12,000,000s (~138.8 days) + 0.5s fits cleanly inside int53
    const largeSeconds = 12_000_000.5;
    expect(secondsToFlicks(largeSeconds)).toBe(8_467_200_352_800_000);
    expect(secondsToFlicks(-largeSeconds)).toBe(-8_467_200_352_800_000);

    // 12,765,306s * 705,600,000 exceeds Number.MAX_SAFE_INTEGER (9,007,199,254,740,991)
    expect(() => secondsToFlicks(12_765_306)).toThrow(RangeError);
    expect(() => secondsToFlicks(-12_765_306)).toThrow(RangeError);
    expect(() => secondsToFlicks(1e20)).toThrow(RangeError);
  });

  it("converts exact rational ratios with BigInt arithmetic and int53 guard", () => {
    expect(rationalToFlicks(1001, 24_000)).toBe(29_429_400);
    expect(rationalToFlicks(1001, 30_000)).toBe(23_543_520);
    expect(rationalToFlicks(1, 60)).toBe(11_760_000);
    expect(rationalToFlicks(-1, 24)).toBe(-29_400_000);
    expect(rationalToFlicks(1, -24)).toBe(-29_400_000);
    expect(Object.is(rationalToFlicks(0, 30), 0)).toBe(true);
    expect(rationalToFlicks(1, FLICKS_PER_SECOND * 2)).toBe(1);

    expect(() => rationalToFlicks(1, 0)).toThrow(RangeError);
    expect(() => rationalToFlicks(Number.NaN, 30)).toThrow(RangeError);
    expect(() => rationalToFlicks(1.5, 30)).toThrow(RangeError);
    expect(() => rationalToFlicks(13_000_000, 1)).toThrow(RangeError);
  });
});

describe("normalizeRotationDeg & computeMasterDisplayDimensions", () => {
  it("normalizes orthogonal container rotations", () => {
    expect(normalizeRotationDeg(0)).toBe(0);
    expect(normalizeRotationDeg(90)).toBe(90);
    expect(normalizeRotationDeg(180)).toBe(180);
    expect(normalizeRotationDeg(270)).toBe(270);
    expect(normalizeRotationDeg(-90)).toBe(270);
    expect(normalizeRotationDeg(-180)).toBe(180);
    expect(normalizeRotationDeg(360)).toBe(0);
    expect(normalizeRotationDeg(450)).toBe(90);
    expect(normalizeRotationDeg(undefined)).toBe(0);
    expect(normalizeRotationDeg("90")).toBe(0);
    expect(normalizeRotationDeg(Number.NaN)).toBe(0);
  });

  it("normalizes PAR first and swaps dimensions for 90/270 deg rotation", () => {
    expect(computeMasterDisplayDimensions(1920, 1080, 0, { num: 1, den: 1 })).toEqual({
      masterWidthPx: 1920,
      masterHeightPx: 1080,
    });
    expect(computeMasterDisplayDimensions(1920, 1080, 180, { num: 1, den: 1 })).toEqual({
      masterWidthPx: 1920,
      masterHeightPx: 1080,
    });
    expect(computeMasterDisplayDimensions(1920, 1080, 90, { num: 1, den: 1 })).toEqual({
      masterWidthPx: 1080,
      masterHeightPx: 1920,
    });
    expect(computeMasterDisplayDimensions(1440, 1080, 0, { num: 4, den: 3 })).toEqual({
      masterWidthPx: 1920,
      masterHeightPx: 1080,
    });
    expect(computeMasterDisplayDimensions(1440, 1080, 270, { num: 4, den: 3 })).toEqual({
      masterWidthPx: 1080,
      masterHeightPx: 1920,
    });
  });

  it("rejects non-positive or non-finite dimensions and PAR", () => {
    expect(() => computeMasterDisplayDimensions(0, 1080, 0, { num: 1, den: 1 })).toThrow(
      RangeError,
    );
    expect(() => computeMasterDisplayDimensions(1920, -1, 0, { num: 1, den: 1 })).toThrow(
      RangeError,
    );
    expect(() => computeMasterDisplayDimensions(1920, 1080, 0, { num: 1, den: 0 })).toThrow(
      RangeError,
    );
  });
});

describe("buildVfrSampleIndex", () => {
  it("returns an empty index cleanly when given no packets", () => {
    const index = buildVfrSampleIndex([]);
    expect(index.decodeEntries).toEqual([]);
    expect(index.presentationOrderIndices).toEqual(new Int32Array(0));
    expect(index.totalDurationFlicks).toBe(0);
    expect(index.maxGopFrames).toBe(0);
    expect(index.isVfr).toBe(false);
  });

  it("tracks decode-order IDR ancestry, maxGopFrames, and presentation-order sorting", () => {
    // Decode order: I(0.00), P(0.12), B(0.04), B(0.08), I(0.16)
    const rawPackets: RawPacketDescriptor[] = [
      { timestampSec: 0.0, durationSec: 0.04, isKeyFrame: true },
      { timestampSec: 0.12, durationSec: 0.04, isKeyFrame: false },
      { timestampSec: 0.04, durationSec: 0.04, isKeyFrame: false },
      { timestampSec: 0.08, durationSec: 0.04, isKeyFrame: false },
      { timestampSec: 0.16, durationSec: 0.04, isKeyFrame: true },
    ];

    const index = buildVfrSampleIndex(rawPackets);
    expect(index.maxGopFrames).toBe(4);
    expect(Array.from(index.presentationOrderIndices)).toEqual([0, 2, 3, 1, 4]);
    expect(index.decodeEntries.map((entry) => entry.keyframeDecodeIndex)).toEqual([0, 0, 0, 0, 4]);
    expect(index.totalDurationFlicks).toBe(secondsToFlicks(0.2));
    expect(index.isVfr).toBe(false);
  });

  it("assigns keyframeDecodeIndex = -1 when packets precede any keyframe", () => {
    const rawPackets: RawPacketDescriptor[] = [
      { timestampSec: 0.0, durationSec: 0.04, isKeyFrame: false },
      { timestampSec: 0.04, durationSec: 0.04, isKeyFrame: true },
      { timestampSec: 0.08, durationSec: 0.04, isKeyFrame: false },
    ];

    const index = buildVfrSampleIndex(rawPackets);
    expect(index.decodeEntries[0]?.keyframeDecodeIndex).toBe(-1);
    expect(index.decodeEntries[1]?.keyframeDecodeIndex).toBe(1);
    expect(index.decodeEntries[2]?.keyframeDecodeIndex).toBe(1);
    expect(index.maxGopFrames).toBe(2);
  });

  it("backfills zero durations in presentation order and flags pre-roll packets", () => {
    const rawPackets: RawPacketDescriptor[] = [
      { timestampSec: -0.04, durationSec: 0, isKeyFrame: true },
      { timestampSec: 0.0, durationSec: 0, isKeyFrame: false },
      { timestampSec: 0.04, durationSec: 0, isKeyFrame: false },
      { timestampSec: 0.08, durationSec: 0.04, isKeyFrame: false },
    ];

    const index = buildVfrSampleIndex(rawPackets);
    expect(index.decodeEntries[0]?.isPreRoll).toBe(true);
    expect(index.decodeEntries[0]?.durationFlicks).toBe(secondsToFlicks(0.04));
    expect(index.decodeEntries[0]?.endFlicks).toBe(0);
    expect(index.decodeEntries[1]?.isPreRoll).toBe(false);
    expect(index.decodeEntries[1]?.durationFlicks).toBe(secondsToFlicks(0.04));
    expect(index.decodeEntries[2]?.durationFlicks).toBe(secondsToFlicks(0.04));
    expect(index.isVfr).toBe(false);
  });

  it("avoids false VFR on 30fps/60fps WebM 1ms jitter and truncated final packet", () => {
    // 60fps WebM millisecond rounding: 16ms / 17ms jitter has 1/16 > 5% relative spread
    // but (maxDur - minDur) = 1ms <= 2ms (1,411,200 Flicks), plus truncated 5ms final frame.
    const webm60Fps: RawPacketDescriptor[] = [
      { timestampSec: 0.0, durationSec: 0.016, isKeyFrame: true },
      { timestampSec: 0.016, durationSec: 0.017, isKeyFrame: false },
      { timestampSec: 0.033, durationSec: 0.016, isKeyFrame: false },
      { timestampSec: 0.049, durationSec: 0.017, isKeyFrame: false },
      { timestampSec: 0.066, durationSec: 0.005, isKeyFrame: false },
    ];
    expect(buildVfrSampleIndex(webm60Fps).isVfr).toBe(false);

    // 30fps WebM 33ms/34ms jitter
    const webm30Fps: RawPacketDescriptor[] = [
      { timestampSec: 0.0, durationSec: 0.033, isKeyFrame: true },
      { timestampSec: 0.033, durationSec: 0.034, isKeyFrame: false },
      { timestampSec: 0.067, durationSec: 0.033, isKeyFrame: false },
      { timestampSec: 0.1, durationSec: 0.034, isKeyFrame: false },
      { timestampSec: 0.134, durationSec: 0.033, isKeyFrame: false },
    ];
    expect(buildVfrSampleIndex(webm30Fps).isVfr).toBe(false);
  });

  it("detects true VFR when >= 3 non-pre-roll intervals exceed 5% and 2ms spread", () => {
    const vfrPackets: RawPacketDescriptor[] = [
      { timestampSec: -0.05, durationSec: 0.05, isKeyFrame: true }, // pre-roll excluded
      { timestampSec: 0.0, durationSec: 0.033, isKeyFrame: true },
      { timestampSec: 0.033, durationSec: 0.067, isKeyFrame: false },
      { timestampSec: 0.1, durationSec: 0.033, isKeyFrame: false },
      { timestampSec: 0.133, durationSec: 0.033, isKeyFrame: false },
    ];
    expect(buildVfrSampleIndex(vfrPackets).isVfr).toBe(true);

    // Fewer than 3 positive non-pre-roll intervals (excluding final packet) -> false
    const tooFewPackets: RawPacketDescriptor[] = [
      { timestampSec: 0.0, durationSec: 0.033, isKeyFrame: true },
      { timestampSec: 0.033, durationSec: 0.067, isKeyFrame: false },
      { timestampSec: 0.1, durationSec: 0.033, isKeyFrame: false },
    ];
    expect(buildVfrSampleIndex(tooFewPackets).isVfr).toBe(false);
  });

  it("throws RangeError when rawPackets exceeds maxPackets", () => {
    const packets: RawPacketDescriptor[] = [
      { timestampSec: 0.0, durationSec: 0.04, isKeyFrame: true },
      { timestampSec: 0.04, durationSec: 0.04, isKeyFrame: false },
      { timestampSec: 0.08, durationSec: 0.04, isKeyFrame: false },
    ];
    expect(() => buildVfrSampleIndex(packets, 2)).toThrow(RangeError);
  });
});

describe("lookupSampleAtFlicks", () => {
  it("returns null for empty index or all-pre-roll index", () => {
    expect(lookupSampleAtFlicks(buildVfrSampleIndex([]), 0)).toBeNull();

    const preRollOnly = buildVfrSampleIndex([
      { timestampSec: -0.08, durationSec: 0.04, isKeyFrame: true },
      { timestampSec: -0.04, durationSec: 0.04, isKeyFrame: false },
    ]);
    expect(lookupSampleAtFlicks(preRollOnly, 0)).toBeNull();
  });

  it("skips pre-roll entries and resolves presentation entry plus decode keyframe", () => {
    const index = buildVfrSampleIndex([
      { timestampSec: -0.04, durationSec: 0.04, isKeyFrame: true }, // decode 0 (pre-roll)
      { timestampSec: 0.0, durationSec: 0.04, isKeyFrame: true }, // decode 1, pres 1
      { timestampSec: 0.12, durationSec: 0.04, isKeyFrame: false }, // decode 2, pres 4
      { timestampSec: 0.04, durationSec: 0.04, isKeyFrame: false }, // decode 3, pres 2
      { timestampSec: 0.08, durationSec: 0.04, isKeyFrame: false }, // decode 4, pres 3
    ]);

    // Target before 0 clamps to first non-pre-roll (decode 1)
    const beforeStart = lookupSampleAtFlicks(index, secondsToFlicks(-0.02));
    expect(beforeStart?.entry.decodeIndex).toBe(1);
    expect(beforeStart?.presentationPosition).toBe(1);
    expect(beforeStart?.keyframeEntry?.decodeIndex).toBe(1);

    // Target inside 0.08..0.12 resolves decode 4 (pres 3), keyframe decode 1
    const midStream = lookupSampleAtFlicks(index, secondsToFlicks(0.095));
    expect(midStream?.entry.decodeIndex).toBe(4);
    expect(midStream?.presentationPosition).toBe(3);
    expect(midStream?.keyframeEntry?.decodeIndex).toBe(1);

    // Target past end clamps to final presentation packet (decode 2, pres 4)
    const afterEnd = lookupSampleAtFlicks(index, secondsToFlicks(5.0));
    expect(afterEnd?.entry.decodeIndex).toBe(2);
    expect(afterEnd?.presentationPosition).toBe(4);
    expect(afterEnd?.keyframeEntry?.decodeIndex).toBe(1);
  });

  it("returns keyframeEntry = null when matched entry has no preceding keyframe", () => {
    const index = buildVfrSampleIndex([
      { timestampSec: 0.0, durationSec: 0.04, isKeyFrame: false },
      { timestampSec: 0.04, durationSec: 0.04, isKeyFrame: true },
    ]);
    const hit = lookupSampleAtFlicks(index, 0);
    expect(hit?.entry.decodeIndex).toBe(0);
    expect(hit?.keyframeEntry).toBeNull();
  });
});
