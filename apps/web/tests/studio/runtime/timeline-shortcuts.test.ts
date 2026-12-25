import { describe, expect, it } from "vitest";
import { resolveTimelineKeyboard } from "../../../src/studio-runtime/timeline/timeline-shortcuts";

describe("T-038 timeline keyboard mapping (guard 4)", () => {
  it("keeps bare arrows as playhead frame stepping", () => {
    expect(resolveTimelineKeyboard({ key: "ArrowLeft" }, "clip-1")).toEqual({
      kind: "playhead-step",
      deltaFrames: -1,
    });
    expect(resolveTimelineKeyboard({ key: "ArrowRight" }, "clip-1")).toEqual({
      kind: "playhead-step",
      deltaFrames: 1,
    });
    expect(resolveTimelineKeyboard({ key: "ArrowRight", shiftKey: true }, null)).toEqual({
      kind: "playhead-step",
      deltaFrames: 10,
    });
  });

  it("binds Alt+arrows to nudge selected clip by 1 frame and Alt+Shift by 10 frames", () => {
    expect(resolveTimelineKeyboard({ key: "ArrowLeft", altKey: true }, "clip-1")).toEqual({
      kind: "nudge",
      deltaFrames: -1,
    });
    expect(resolveTimelineKeyboard({ key: "ArrowRight", altKey: true }, "clip-1")).toEqual({
      kind: "nudge",
      deltaFrames: 1,
    });
    expect(
      resolveTimelineKeyboard({ key: "ArrowRight", altKey: true, shiftKey: true }, "clip-1"),
    ).toEqual({ kind: "nudge", deltaFrames: 10 });
    expect(resolveTimelineKeyboard({ key: "ArrowRight", altKey: true }, null)).toBeNull();
  });

  it("maps edit shortcuts and modifier combos", () => {
    expect(resolveTimelineKeyboard({ key: "Delete" }, "c")).toEqual({
      kind: "delete",
      lift: false,
    });
    expect(resolveTimelineKeyboard({ key: "Delete", shiftKey: true }, "c")).toEqual({
      kind: "delete",
      lift: true,
    });
    expect(resolveTimelineKeyboard({ key: "s" }, "c")).toEqual({ kind: "split" });
    expect(resolveTimelineKeyboard({ key: "b" }, "c")).toEqual({ kind: "bookmark" });
    expect(resolveTimelineKeyboard({ key: "z", ctrlKey: true }, "c")).toEqual({ kind: "undo" });
    expect(resolveTimelineKeyboard({ key: "z", metaKey: true, shiftKey: true }, "c")).toEqual({
      kind: "redo",
    });
    expect(resolveTimelineKeyboard({ key: "d", ctrlKey: true }, "c")).toEqual({
      kind: "duplicate",
    });
    expect(resolveTimelineKeyboard({ key: "c", metaKey: true }, "c")).toEqual({ kind: "copy" });
    expect(resolveTimelineKeyboard({ key: "x", ctrlKey: true }, "c")).toEqual({ kind: "cut" });
    expect(resolveTimelineKeyboard({ key: "v", ctrlKey: true }, "c")).toEqual({ kind: "paste" });
    expect(resolveTimelineKeyboard({ key: "Home" }, "c")).toEqual({
      kind: "seek-boundary",
      edge: "start",
    });
    expect(resolveTimelineKeyboard({ key: "Escape" }, null)).toEqual({ kind: "escape" });
  });
});
