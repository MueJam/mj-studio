import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  capMobileDpr,
  computePinchZoom,
  flicksToXLtr,
  hitTestClipAndTrim,
  type TouchClipBounds,
  type TouchTimelineMetrics,
  xToFlicksLtr,
} from "../../../src/modules/studio/touch";

const METRICS: TouchTimelineMetrics = {
  widthPx: 360,
  scrollLeftPx: 0,
  zoom: 1,
  durationFlicks: 16 * FLICKS_PER_SECOND,
  pxPerSec: 48,
};

const CLIPS: readonly TouchClipBounds[] = [
  {
    clipId: "c1",
    trackIndex: 0,
    startFlicks: 2 * FLICKS_PER_SECOND,
    durationFlicks: 4 * FLICKS_PER_SECOND,
  },
];

describe("T-071 touch gesture math", () => {
  it("caps mobile DPR to [1, 2]", () => {
    expect(capMobileDpr(0.5)).toBe(1);
    expect(capMobileDpr(1)).toBe(1);
    expect(capMobileDpr(1.5)).toBe(1.5);
    expect(capMobileDpr(2)).toBe(2);
    expect(capMobileDpr(3)).toBe(2);
    expect(capMobileDpr(4)).toBe(2);
    expect(capMobileDpr(Number.NaN)).toBe(1);
  });

  it("maps LTR +x coordinates and Flicks symmetrically", () => {
    const f = 3 * FLICKS_PER_SECOND;
    const x = flicksToXLtr(f, METRICS);
    expect(x).toBe(144);
    expect(xToFlicksLtr(x, METRICS)).toBe(f);
    expect(xToFlicksLtr(-20, METRICS)).toBe(0);
  });

  it("enforces 44px trim handle hit zones around selected clip edges", () => {
    const startX = flicksToXLtr(2 * FLICKS_PER_SECOND, METRICS); // 96
    const endX = flicksToXLtr(6 * FLICKS_PER_SECOND, METRICS); // 288
    expect(hitTestClipAndTrim(startX - 20, 40, CLIPS, "c1", METRICS)).toEqual({
      clipId: "c1",
      target: "trim-start",
    });
    expect(hitTestClipAndTrim(endX + 20, 40, CLIPS, "c1", METRICS)).toEqual({
      clipId: "c1",
      target: "trim-end",
    });
    expect(hitTestClipAndTrim((startX + endX) / 2, 40, CLIPS, "c1", METRICS)).toEqual({
      clipId: "c1",
      target: "body",
    });
    // Unselected clip has no trim handles
    expect(hitTestClipAndTrim(startX + 4, 40, CLIPS, null, METRICS)).toEqual({
      clipId: "c1",
      target: "body",
    });
    // Ruler lane never hits clips
    expect(hitTestClipAndTrim(startX, 10, CLIPS, "c1", METRICS)).toBeNull();
  });

  it("prioritizes selected clip 44px trim-start handle over an adjacent earlier clip body", () => {
    const adjacent: readonly TouchClipBounds[] = [
      { clipId: "prev", trackIndex: 0, startFlicks: 0, durationFlicks: 4 * FLICKS_PER_SECOND },
      {
        clipId: "sel",
        trackIndex: 0,
        startFlicks: 4 * FLICKS_PER_SECOND,
        durationFlicks: 4 * FLICKS_PER_SECOND,
      },
    ];
    const boundaryX = flicksToXLtr(4 * FLICKS_PER_SECOND, METRICS);
    expect(hitTestClipAndTrim(boundaryX - 10, 40, adjacent, "sel", METRICS)).toEqual({
      clipId: "sel",
      target: "trim-start",
    });
  });

  it("clamps pinch zoom within [0.25, 8] and keeps anchor point pinned", () => {
    const zoomedIn = computePinchZoom(1, 100, 200, 150, METRICS);
    expect(zoomedIn.zoom).toBe(2);
    expect(zoomedIn.scrollLeftPx).toBeGreaterThan(0);
    expect(computePinchZoom(1, 100, 2000, 100, METRICS).zoom).toBe(8);
    expect(computePinchZoom(1, 400, 20, 100, METRICS).zoom).toBe(0.25);
  });
});
