import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  selectActiveAudioClips,
  selectActiveVisualClips,
} from "../../../src/studio-runtime/stage/stage-playback-helpers";
import {
  applyGizmoDrag,
  canEditClipOnTrack,
  computeGizmoRect,
  getHandlePoints,
  hitTestGizmo,
  snapNormalizedPosition,
} from "../../../src/studio-runtime/stage/viewport-gizmo-math";
import {
  createIdentityTransform,
  type TimelineViewModel,
} from "../../../src/studio-runtime/timeline/types";

describe("T-039 viewport gizmo math and track hidden/muted guards", () => {
  it("computes rect, hit-tests handles, snaps to center, rotates and clamps scale", () => {
    const base = createIdentityTransform("contain");
    const rect = computeGizmoRect(base, 1280, 720);
    expect(rect.cx).toBe(640);
    expect(rect.cy).toBe(360);
    expect(rect.width).toBe(1280);
    expect(rect.height).toBe(720);
    const handles = getHandlePoints(rect);
    expect(hitTestGizmo(rect, handles.rotate.x, handles.rotate.y)).toBe("rotate");
    expect(hitTestGizmo(rect, handles.se.x, handles.se.y)).toBe("se");
    expect(hitTestGizmo(rect, rect.cx, rect.cy)).toBe("move");
    expect(hitTestGizmo(rect, 5, 5)).toBe("nw");
    expect(hitTestGizmo(rect, 1300, 360)).toBeNull();

    // Fitted media rectangles drive handles and resize math instead of a fixed 50% box.
    const fitted = computeGizmoRect(base, 1280, 720, { widthPx: 640, heightPx: 360 });
    expect(fitted.width).toBe(640);
    expect(fitted.height).toBe(360);
    const resized = applyGizmoDrag({
      handle: "se",
      base,
      startPx: { x: 0, y: 0 },
      currentPx: { x: 64, y: 36 },
      widthPx: 1280,
      heightPx: 720,
      baseWidthPx: 640,
      baseHeightPx: 360,
    });
    expect(resized.transform.scale.x).toBeCloseTo(1.2, 5);
    expect(resized.transform.scale.y).toBeCloseTo(1.2, 5);

    const snapped = snapNormalizedPosition(0.502, 0.498, 1280, 720);
    expect(snapped.xNorm).toBe(0.5);
    expect(snapped.yNorm).toBe(0.5);
    expect(snapped.guideX).toBe(640);
    expect(snapped.guideY).toBe(360);

    const moved = applyGizmoDrag({
      handle: "move",
      base,
      startPx: { x: 640, y: 360 },
      currentPx: { x: 642, y: 500 },
      widthPx: 1280,
      heightPx: 720,
    });
    expect(moved.transform.positionNorm.xNorm).toBe(0.5);
    expect(moved.guideX).toBe(640);

    const scaled = applyGizmoDrag({
      handle: "se",
      base,
      startPx: { x: 0, y: 0 },
      currentPx: { x: 10_000, y: -10_000 },
      widthPx: 1280,
      heightPx: 720,
    });
    expect(scaled.transform.scale.x).toBe(8);
    expect(scaled.transform.scale.y).toBe(0.1);
  });

  it("blocks gizmo edits on locked, hidden, and audio tracks", () => {
    const item = {
      id: "v1",
      kind: "clip" as const,
      label: "Video",
      mediaKind: "video" as const,
      startFlicks: 0,
      durationFlicks: FLICKS_PER_SECOND,
    };
    expect(
      canEditClipOnTrack({ trackId: "t1", kind: "main", label: "Main", items: [item] }, item),
    ).toBe(true);
    expect(
      canEditClipOnTrack(
        { trackId: "t1", kind: "main", label: "Main", locked: true, items: [item] },
        item,
      ),
    ).toBe(false);
    expect(
      canEditClipOnTrack(
        { trackId: "t1", kind: "main", label: "Main", hidden: true, items: [item] },
        item,
      ),
    ).toBe(false);
    expect(
      canEditClipOnTrack(
        { trackId: "a1", kind: "audio", label: "Audio", items: [] },
        { ...item, mediaKind: "audio" },
      ),
    ).toBe(false);
  });

  it("filters hidden tracks from visual playback and enforces mute + WSOLA bounds on audio", () => {
    const model: TimelineViewModel = {
      durationFlicks: 5 * FLICKS_PER_SECOND,
      fpsNum: 30,
      fpsDen: 1,
      tracks: [
        {
          trackId: "t_hidden",
          kind: "overlay",
          label: "Hidden",
          hidden: true,
          items: [
            {
              id: "h1",
              kind: "clip",
              label: "H",
              mediaKind: "video",
              startFlicks: 0,
              durationFlicks: 5 * FLICKS_PER_SECOND,
            },
          ],
        },
        {
          trackId: "t_main",
          kind: "main",
          label: "Main",
          items: [
            {
              id: "v1",
              kind: "clip",
              label: "V",
              mediaKind: "video",
              startFlicks: 0,
              durationFlicks: 5 * FLICKS_PER_SECOND,
              speedMultiplier: 32,
            },
          ],
        },
        {
          trackId: "t_aud_muted",
          kind: "audio",
          label: "Muted",
          muted: true,
          items: [
            {
              id: "a1",
              kind: "clip",
              label: "A1",
              mediaKind: "audio",
              startFlicks: 0,
              durationFlicks: 5 * FLICKS_PER_SECOND,
            },
          ],
        },
        {
          trackId: "t_aud_live",
          kind: "audio",
          label: "Live",
          items: [
            {
              id: "a2",
              kind: "clip",
              label: "A2",
              mediaKind: "audio",
              startFlicks: 0,
              durationFlicks: 5 * FLICKS_PER_SECOND,
              speedMultiplier: 1.5,
            },
          ],
        },
      ],
    };
    const visual = selectActiveVisualClips(model, FLICKS_PER_SECOND);
    expect(visual.map((v) => v.item.id)).toEqual(["v1"]);

    const audio = selectActiveAudioClips(model, FLICKS_PER_SECOND);
    const byId = new Map(audio.map((a) => [a.clipId, a]));
    expect(byId.get("v1")?.audible).toBe(false); // 32x > WSOLA 16x
    expect(byId.get("a1")?.audible).toBe(false); // track.muted
    expect(byId.get("a2")?.audible).toBe(true);
  });
});
