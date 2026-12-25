import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  canvasXToFlicks,
  flicksToCanvasX,
  formatSmpteTimecode,
  pickRulerStepSeconds,
} from "../../../src/studio-runtime/timeline/time-format";
import { TIMELINE_LABEL_COL_WIDTH_PX } from "../../../src/studio-runtime/timeline/types";

describe("timeline Flicks <-> canvas coordinates & SMPTE formatting", () => {
  it("formats integer and NTSC rates deterministically", () => {
    expect(formatSmpteTimecode(0, 30, 1)).toBe("00:00:00:00");
    expect(formatSmpteTimecode(FLICKS_PER_SECOND, 30, 1)).toBe("00:00:01:00");
    expect(formatSmpteTimecode(Math.round(FLICKS_PER_SECOND * 1.5), 30, 1)).toBe("00:00:01:15");
    expect(formatSmpteTimecode(FLICKS_PER_SECOND * 3661, 30, 1)).toBe("01:01:01:00");
    expect(formatSmpteTimecode(-50, 30, 1)).toBe("00:00:00:00");
    expect(formatSmpteTimecode(FLICKS_PER_SECOND, 30000, 1001)).toBe("00:00:00:29");
  });

  it("round-trips Flicks <-> pixel X cleanly and clamps to timeline bounds", () => {
    const duration = 12 * FLICKS_PER_SECOND;
    const target = 3 * FLICKS_PER_SECOND;
    const x = flicksToCanvasX(target, 96, 0);
    expect(x).toBe(TIMELINE_LABEL_COL_WIDTH_PX + 288);
    expect(canvasXToFlicks(x, 96, 0, duration)).toBe(target);
    expect(canvasXToFlicks(0, 96, 0, duration)).toBe(0);
    expect(canvasXToFlicks(99_999, 96, 0, duration)).toBe(duration);
  });

  it("picks sensible ruler tick intervals across zoom presets", () => {
    expect(pickRulerStepSeconds(192)).toBe(0.5);
    expect(pickRulerStepSeconds(96)).toBe(1);
    expect(pickRulerStepSeconds(48)).toBe(2);
    expect(pickRulerStepSeconds(24)).toBe(5);
  });
});
