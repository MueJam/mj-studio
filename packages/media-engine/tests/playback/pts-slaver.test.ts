import { describe, expect, it } from "vitest";
import { PlaybackState } from "../../src/audio/worklet/types";
import {
  FrameTimeRing,
  mapSourceToTimelinePtsFlicks,
  mapTimelineToSourcePtsFlicks,
  VideoPtsSlaver,
} from "../../src/playback/pts-slaver";
import {
  AV_SYNC_WINDOW_FLICKS,
  type ClockSnapshot,
  DEFAULT_RESYNC_THRESHOLD_FLICKS,
  FLICKS_PER_MS,
  FLICKS_PER_SECOND,
  MAX_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
} from "../../src/playback/types";

function makeClock(compensatedFlicks: number, synced = true): ClockSnapshot {
  return {
    rawPlayheadFrame: 48_000,
    originFrame: 0,
    latencyFrames: 0,
    compensatedFrame: Math.round((compensatedFlicks / FLICKS_PER_SECOND) * 48_000),
    compensatedFlicks,
    epoch: 1,
    synced,
    playbackState: PlaybackState.Playing,
    underrunCount: 0,
    sampleRateHz: 48_000,
  };
}

describe("Constant-speed timeline <-> source PTS mapping (T-002 bounds)", () => {
  it("matches Rust T-002 [0.0625, 64.0] bounds and preserves exact round-trip", () => {
    expect(MIN_SPEED_MULTIPLIER).toBe(0.0625);
    expect(MAX_SPEED_MULTIPLIER).toBe(64.0);

    // 1.0x is bit-exact.
    expect(
      mapTimelineToSourcePtsFlicks(
        FLICKS_PER_SECOND * 5,
        FLICKS_PER_SECOND * 2,
        FLICKS_PER_SECOND * 10,
        1.0,
      ),
    ).toBe(FLICKS_PER_SECOND * 13);

    // 2.0x clip starting at timeline 4s, source_in 10s -> timeline 6s maps to source 14s and back.
    const srcPts = mapTimelineToSourcePtsFlicks(
      FLICKS_PER_SECOND * 6,
      FLICKS_PER_SECOND * 4,
      FLICKS_PER_SECOND * 10,
      2.0,
    );
    expect(srcPts).toBe(FLICKS_PER_SECOND * 14);
    expect(
      mapSourceToTimelinePtsFlicks(srcPts, FLICKS_PER_SECOND * 4, FLICKS_PER_SECOND * 10, 2.0),
    ).toBe(FLICKS_PER_SECOND * 6);

    // Extreme valid kernel speeds (1/16x and 64x) succeed without throwing.
    expect(mapTimelineToSourcePtsFlicks(FLICKS_PER_SECOND, 0, 0, 0.0625)).toBe(
      FLICKS_PER_SECOND / 16,
    );
    expect(mapTimelineToSourcePtsFlicks(FLICKS_PER_SECOND, 0, 0, 64.0)).toBe(
      FLICKS_PER_SECOND * 64,
    );

    // Invalid speeds throw RangeError.
    expect(() => mapTimelineToSourcePtsFlicks(0, 0, 0, 0)).toThrow(RangeError);
    expect(() => mapTimelineToSourcePtsFlicks(0, 0, 0, 0.05)).toThrow(RangeError);
    expect(() => mapTimelineToSourcePtsFlicks(0, 0, 0, 65)).toThrow(RangeError);
    expect(() => mapTimelineToSourcePtsFlicks(0, 0, 0, Number.NaN)).toThrow(RangeError);
  });
});

describe("VideoPtsSlaver exact +-15 ms boundaries & unsynced/fallback clocks", () => {
  it("classifies present, hold, drop-catchup, and resync-seek at exact Flicks edges", () => {
    const slaver = new VideoPtsSlaver();
    const base = FLICKS_PER_SECOND * 10;
    const clock = makeClock(base, true);

    expect(slaver.evaluate(base, clock).action).toBe("present");
    expect(slaver.evaluate(base + AV_SYNC_WINDOW_FLICKS, clock).action).toBe("present");
    expect(slaver.evaluate(base - AV_SYNC_WINDOW_FLICKS, clock).action).toBe("present");
    expect(slaver.evaluate(base + AV_SYNC_WINDOW_FLICKS + 1, clock).action).toBe("hold");
    expect(slaver.evaluate(base - AV_SYNC_WINDOW_FLICKS - 1, clock).action).toBe("drop-catchup");
    expect(slaver.evaluate(base - DEFAULT_RESYNC_THRESHOLD_FLICKS - 1, clock).action).toBe(
      "resync-seek",
    );

    // Unsynced seek handshake holds at originFrame without flashing stale frames.
    const unsynced = makeClock(base, false);
    const decision = slaver.evaluate(base, unsynced);
    expect(decision.action).toBe("hold");
    expect(decision.masterClockFlicks).toBe(0);
  });

  it("tracks monotonic wall-clock fallback when audio is unavailable", () => {
    const slaver = new VideoPtsSlaver();
    expect(slaver.advanceFallbackClock(100, true, 0)).toBe(0);
    expect(slaver.advanceFallbackClock(116, true, 0)).toBe(16 * FLICKS_PER_MS);
    // Paused freezes fallback clock.
    expect(slaver.advanceFallbackClock(200, false, 0)).toBe(16 * FLICKS_PER_MS);
    expect(slaver.advanceFallbackClock(210, true, 0)).toBe(16 * FLICKS_PER_MS);
    expect(slaver.advanceFallbackClock(230, true, 0)).toBe(36 * FLICKS_PER_MS);
  });
});

describe("FrameTimeRing zero-alloc percentiles", () => {
  it("computes exact p50/p95/p99 using preallocated scratch buffer", () => {
    const ring = new FrameTimeRing(100);
    for (let i = 1; i <= 100; i += 1) {
      ring.push(i * 0.1);
    }
    const stats = ring.getStats();
    expect(stats.sampleCount).toBe(100);
    expect(stats.p50Ms).toBeCloseTo(5.0, 5);
    expect(stats.p95Ms).toBeCloseTo(9.5, 5);
    expect(stats.p99Ms).toBeCloseTo(9.9, 5);
    expect(stats.maxMs).toBeCloseTo(10.0, 5);
  });
});
