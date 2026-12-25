import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  type TouchClipBounds,
  TouchGestureMachine,
  type TouchTimelineMetrics,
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

describe("T-071 TouchGestureMachine", () => {
  it("supports tap-select and ignores stale long-press epochs", () => {
    const machine = new TouchGestureMachine();
    const down = machine.pointerDown({ pointerId: 1, xPx: 180, yPx: 40 }, CLIPS, null, METRICS);
    expect(down.scheduleLongPress).toBe(true);
    expect(machine.getMode()).toBe("pending");
    expect(machine.isGestureActive()).toBe(true);

    // Stale epoch tick is ignored
    expect(machine.longPressTick(down.epoch - 1, METRICS)).toEqual({ type: "none" });
    expect(machine.getMode()).toBe("pending");

    const up = machine.pointerUp(1, METRICS);
    expect(up.type).toBe("select");
    expect(machine.isGestureActive()).toBe(false);
    // Firing timer after pointerUp is safely ignored
    expect(machine.longPressTick(down.epoch, METRICS)).toEqual({ type: "none" });
  });

  it("activates fine long-press scrub when held and cancels on move slop", () => {
    const machine = new TouchGestureMachine();
    const down = machine.pointerDown({ pointerId: 1, xPx: 180, yPx: 40 }, CLIPS, null, METRICS);
    expect(machine.longPressTick(down.epoch, METRICS).type).toBe("long-press-start");
    const fineMove = machine.pointerMove({ pointerId: 1, xPx: 220, yPx: 40 }, METRICS);
    expect(fineMove.type).toBe("scrub");
    if (fineMove.type === "scrub") expect(fineMove.fine).toBe(true);

    machine.pointerCancel();
    expect(machine.getMode()).toBe("idle");

    const down2 = machine.pointerDown({ pointerId: 2, xPx: 180, yPx: 40 }, CLIPS, null, METRICS);
    machine.pointerMove({ pointerId: 2, xPx: 200, yPx: 40 }, METRICS);
    expect(machine.getMode()).toBe("playhead-drag");
    expect(machine.longPressTick(down2.epoch, METRICS)).toEqual({ type: "none" });
  });

  it("emits trim events on selected handle and promotes 2 pointers to pinch-zoom", () => {
    const machine = new TouchGestureMachine();
    machine.pointerDown({ pointerId: 1, xPx: 96, yPx: 40 }, CLIPS, "c1", METRICS);
    expect(machine.getMode()).toBe("trim-start");
    const trim = machine.pointerMove({ pointerId: 1, xPx: 120, yPx: 40 }, METRICS);
    expect(trim.type).toBe("trim");
    if (trim.type === "trim") expect(trim.deltaFlicks).toBeGreaterThan(0);

    // Second finger promotes immediately to pinch-zoom
    const pinchStart = machine.pointerDown(
      { pointerId: 2, xPx: 220, yPx: 40 },
      CLIPS,
      "c1",
      METRICS,
    );
    expect(machine.getMode()).toBe("pinch-zoom");
    expect(pinchStart.scheduleLongPress).toBe(false);
    const pinch = machine.pointerMove({ pointerId: 2, xPx: 320, yPx: 40 }, METRICS);
    expect(pinch.type).toBe("pinch");
    if (pinch.type === "pinch") expect(pinch.zoom).toBeGreaterThan(1);
    machine.pointerUp(1, METRICS);
    machine.pointerUp(2, METRICS);
    expect(machine.isGestureActive()).toBe(false);
  });
});
