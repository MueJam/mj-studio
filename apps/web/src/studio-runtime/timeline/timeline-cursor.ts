import { isScrubTarget } from "./timeline-drag";
import { hitTestClip } from "./timeline-geometry";
import { TIMELINE_RULER_HEIGHT_PX, type TimelineViewModel } from "./types";

export type TimelineCursor = "default" | "ew" | "grab" | "grabbing" | "not-allowed";

export interface HoverCursorArgs {
  readonly model: TimelineViewModel;
  readonly x: number;
  readonly y: number;
  readonly zoomPxPerSec: number;
  readonly scrollLeftPx: number;
  readonly playheadX: number;
}

export function resolveHoverCursor(a: HoverCursorArgs): TimelineCursor {
  if (isScrubTarget(a.y, a.x, a.playheadX, TIMELINE_RULER_HEIGHT_PX)) return "ew";
  const hit = hitTestClip({
    model: a.model,
    x: a.x,
    y: a.y,
    zoomPxPerSec: a.zoomPxPerSec,
    scrollLeftPx: a.scrollLeftPx,
  });
  if (hit === null) return "default";
  if (hit.track.locked === true) return "not-allowed";
  if (hit.item.kind === "clip" && hit.edge !== null) return "ew";
  return hit.item.kind === "clip" && hit.item.mediaKind !== "audio" ? "grab" : "default";
}
