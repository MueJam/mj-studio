import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  buildPastePlan,
  configurePasteBuilder,
} from "../../../src/studio-runtime/store/timeline-paste-plan";
import {
  readTimelineClipboard,
  writeTimelineClipboard,
} from "../../../src/studio-runtime/timeline/timeline-clipboard";
import {
  canDropClipOnTrack,
  computeMovePreview,
  computeTrimPreview,
  type DragState,
} from "../../../src/studio-runtime/timeline/timeline-drag";
import {
  hitTestClip,
  TIMELINE_TRACK_HEIGHTS_PX,
  timelineCanvasHeightPx,
  trackAtY,
  trackHeaderClass,
} from "../../../src/studio-runtime/timeline/timeline-geometry";
import {
  collectSnapTargets,
  snapEdgeToTargets,
  snapMoveStart,
} from "../../../src/studio-runtime/timeline/timeline-snap";
import type { TimelineViewModel } from "../../../src/studio-runtime/timeline/types";

const SEC = FLICKS_PER_SECOND;
const CSS = readFileSync(
  resolve(import.meta.dirname, "../../../../../packages/ui/src/styles/studio/timeline.css"),
  "utf8",
);

const MODEL: TimelineViewModel = {
  durationFlicks: 10 * SEC,
  fpsNum: 30,
  fpsDen: 1,
  tracks: [
    {
      trackId: "t-main",
      kind: "main",
      label: "Main",
      items: [
        {
          id: "m1",
          kind: "clip",
          label: "Main clip",
          startFlicks: 0,
          durationFlicks: 5 * SEC,
        },
      ],
    },
    {
      trackId: "t-ov",
      kind: "overlay",
      label: "Overlay",
      items: [
        {
          id: "o1",
          kind: "clip",
          label: "Overlay clip",
          startFlicks: 2 * SEC,
          durationFlicks: 2 * SEC,
          mediaKind: "video",
          assetId: "a".repeat(64),
          transform: {
            positionNorm: { xNorm: 0.5, yNorm: 0.5 },
            anchorNorm: { xNorm: 0.5, yNorm: 0.5 },
            scale: { x: 1, y: 1 },
            rotationRad: 0,
            fitMode: "contain",
            opacityNorm: 1,
          },
        },
      ],
    },
  ],
};

describe("T-038 shared timeline geometry + CSP-safe header classes", () => {
  it("matches static CSS track-row heights to timeline-geometry constants", () => {
    expect(CSS).toContain(
      `.studio-tl-header--main {\n  block-size: ${TIMELINE_TRACK_HEIGHTS_PX.main}px;`,
    );
    expect(CSS).toContain(
      `.studio-tl-header--overlay {\n  block-size: ${TIMELINE_TRACK_HEIGHTS_PX.overlay}px;`,
    );
    expect(CSS).toContain(
      `.studio-tl-header--audio {\n  block-size: ${TIMELINE_TRACK_HEIGHTS_PX.audio}px;`,
    );
    expect(CSS).toContain(
      `.studio-tl-header--caption {\n  block-size: ${TIMELINE_TRACK_HEIGHTS_PX.caption}px;`,
    );
    expect(CSS).toContain(".studio-tl-ruler-spacer {\n  flex: none;\n  block-size: 24px;");
    expect(trackHeaderClass("main")).toContain("studio-tl-header--main");
    expect(timelineCanvasHeightPx(MODEL.tracks)).toBe(
      24 + TIMELINE_TRACK_HEIGHTS_PX.main + TIMELINE_TRACK_HEIGHTS_PX.overlay,
    );
  });

  it("hit-tests clips, trim handles and ruler rows consistently at 96 px/s", () => {
    const zoom = 96;
    expect(trackAtY(MODEL.tracks, 10)).toBeNull();
    expect(trackAtY(MODEL.tracks, 24 + 10)?.track.trackId).toBe("t-main");
    expect(trackAtY(MODEL.tracks, 24 + 60 + 10)?.track.trackId).toBe("t-ov");
    const hit = hitTestClip({
      model: MODEL,
      x: 2 * zoom + 20,
      y: 24 + 60 + 18,
      zoomPxPerSec: zoom,
      scrollLeftPx: 0,
    });
    expect(hit?.item.id).toBe("o1");
    expect(hit?.edge).toBeNull();
    const trimLeft = hitTestClip({
      model: MODEL,
      x: 2 * zoom + 2,
      y: 24 + 60 + 18,
      zoomPxPerSec: zoom,
      scrollLeftPx: 0,
    });
    expect(trimLeft?.edge).toBe("left");
    const trimRight = hitTestClip({
      model: MODEL,
      x: 4 * zoom - 2,
      y: 24 + 60 + 18,
      zoomPxPerSec: zoom,
      scrollLeftPx: 0,
    });
    expect(trimRight?.edge).toBe("right");
    expect(
      hitTestClip({
        model: MODEL,
        x: 8 * zoom,
        y: 24 + 60 + 18,
        zoomPxPerSec: zoom,
        scrollLeftPx: 0,
      }),
    ).toBeNull();
  });

  it("snaps clip starts/ends/trims to clip edges, playhead and bookmarks", () => {
    const targets = collectSnapTargets({
      model: MODEL,
      playheadFlicks: 7 * SEC,
      bookmarks: [{ id: "b1", flicks: 9 * SEC }],
    });
    expect(targets).toContain(0);
    expect(targets).toContain(5 * SEC);
    expect(targets).toContain(7 * SEC);
    expect(targets).toContain(9 * SEC);
    const move = snapMoveStart(2 * SEC + 130_000, 2 * SEC, targets, 96);
    expect(move.flicks).toBe(2 * SEC);
    expect(move.guideFlicks).toBe(2 * SEC);
    const endSnap = snapMoveStart(3 * SEC + 100_000, 2 * SEC, [5 * SEC], 96);
    expect(endSnap.flicks).toBe(3 * SEC);
    expect(endSnap.guideFlicks).toBe(5 * SEC);
    expect(snapEdgeToTargets(9 * SEC + 50_000, targets, 96).flicks).toBe(9 * SEC);
    expect(snapEdgeToTargets(4 * SEC, targets, 96)).toEqual({
      flicks: 4 * SEC,
      guideFlicks: 4 * SEC,
    });
    expect(snapEdgeToTargets(2_328_480_000, targets, 96)).toEqual({
      flicks: 2_328_480_000,
      guideFlicks: null,
    });
  });

  it("respects snapEnabled in drag previews and rejects incompatible hidden/locked targets", () => {
    const item = MODEL.tracks[1]?.items[0];
    if (item === undefined) return;
    const drag: DragState = {
      kind: "move",
      clipId: "o1",
      mediaKind: "video",
      sourceTrackId: "t-ov",
      sourceTrackKind: "overlay",
      originalStart: 2 * SEC,
      originalDuration: 2 * SEC,
      originalSourceIn: 0,
      offsetFlicks: 0,
      speed: 1,
      targetTrackId: "t-ov",
      previewStart: 2 * SEC,
      previewDuration: 2 * SEC,
      previewSourceIn: 0,
    };
    const base = {
      model: MODEL,
      zoomPxPerSec: 96,
      scrollLeftPx: 0,
      targets: [0, 5 * SEC],
      x: 10,
      y: 24 + 60 + 10,
      flicksAtPointer: 30_000_000,
    };
    const snapped = computeMovePreview({ ...drag }, { ...base, snapEnabled: true });
    expect(snapped.preview.startFlicks).toBe(0);
    expect(snapped.guideFlicks).toBe(0);
    const unsnapped = computeMovePreview({ ...drag }, { ...base, snapEnabled: false });
    expect(unsnapped.preview.startFlicks).toBeGreaterThan(0);
    expect(unsnapped.guideFlicks).toBeNull();
    const trimDrag = { ...drag, kind: "trim-right" as const };
    const trimSnapped = computeTrimPreview(
      { ...trimDrag },
      { ...base, flicksAtPointer: 5 * SEC - 20_000_000, snapEnabled: true },
      "trim-right",
    );
    expect(trimSnapped.preview.durationFlicks).toBe(3 * SEC);
    const trimUnsnapped = computeTrimPreview(
      { ...trimDrag },
      { ...base, flicksAtPointer: 5 * SEC - 20_000_000, snapEnabled: false },
      "trim-right",
    );
    expect(trimUnsnapped.guideFlicks).toBeNull();
    expect(trimUnsnapped.preview.durationFlicks).toBeLessThan(3 * SEC);
    const overlayTrack = MODEL.tracks[1];
    const mainTrack = MODEL.tracks[0];
    if (overlayTrack === undefined || mainTrack === undefined) return;
    const otherOverlay = { ...overlayTrack, trackId: "t-ov-2" };
    expect(canDropClipOnTrack(drag, otherOverlay)).toBe(true);
    expect(canDropClipOnTrack(drag, { ...otherOverlay, locked: true })).toBe(false);
    expect(canDropClipOnTrack(drag, { ...otherOverlay, hidden: true })).toBe(false);
    expect(canDropClipOnTrack(drag, mainTrack)).toBe(true);
    expect(canDropClipOnTrack(drag, { ...mainTrack, locked: true })).toBe(false);
    const audioTrack = { ...mainTrack, trackId: "t-aud-x", kind: "audio" as const };
    const captionTrack = { ...mainTrack, trackId: "t-cap-x", kind: "caption" as const };
    const legacyAudioDrag = { ...drag, mediaKind: undefined, sourceTrackKind: "audio" as const };
    const legacyCaptionDrag = {
      ...drag,
      mediaKind: undefined,
      sourceTrackKind: "caption" as const,
    };
    expect(canDropClipOnTrack(legacyAudioDrag, audioTrack)).toBe(true);
    expect(canDropClipOnTrack(legacyAudioDrag, otherOverlay)).toBe(false);
    expect(canDropClipOnTrack(legacyCaptionDrag, captionTrack)).toBe(true);
    expect(canDropClipOnTrack(legacyCaptionDrag, otherOverlay)).toBe(false);
  });

  it("compiles clipboard paste plans into SDK transaction ops on compatible tracks", () => {
    const item = MODEL.tracks[1]?.items[0];
    expect(item).toBeDefined();
    if (item === undefined) return;
    const payload = writeTimelineClipboard(
      [{ trackId: "t-ov", trackKind: "overlay", item }],
      2 * SEC,
    );
    expect(readTimelineClipboard()?.entries).toHaveLength(1);
    const plan = buildPastePlan(MODEL, payload, 6 * SEC);
    expect(plan.ops).toHaveLength(1);
    expect(plan.ops[0]).toMatchObject({ op: "insert_clip", trackId: "t-ov" });
    expect(plan.ops[0]?.item.startFlicks).toBe(6 * SEC);
    let addCalls = 0;
    configurePasteBuilder(
      {
        addClip: () => {
          addCalls += 1;
          return {};
        },
        insertGap: () => ({}),
      } as never,
      plan,
    );
    expect(addCalls).toBe(1);
  });
});
