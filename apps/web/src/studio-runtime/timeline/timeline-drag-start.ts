import type { DragState } from "./timeline-drag";
import type { hitTestClip } from "./timeline-geometry";
import type { TimelineRenderOptions } from "./types";

type ClipHit = NonNullable<ReturnType<typeof hitTestClip>>;

export interface DragStart {
  readonly drag: DragState;
  readonly preview: NonNullable<TimelineRenderOptions["dragPreview"]>;
  readonly cursor: "grabbing" | "ew";
}

export function buildDragStart(hit: ClipHit, flicks: number): DragStart {
  const item = hit.item;
  const originalStart = item.startFlicks;
  const originalDuration = item.durationFlicks;
  const originalSourceIn = item.sourceInFlicks ?? 0;
  const kind = hit.edge === "left" ? "trim-left" : hit.edge === "right" ? "trim-right" : "move";
  return {
    cursor: kind === "move" ? "grabbing" : "ew",
    drag: {
      kind,
      clipId: item.id,
      mediaKind: item.mediaKind,
      sourceTrackId: hit.track.trackId,
      sourceTrackKind: hit.track.kind,
      originalStart,
      originalDuration,
      originalSourceIn,
      offsetFlicks: flicks - originalStart,
      speed: item.speedMultiplier ?? 1,
      targetTrackId: hit.track.trackId,
      previewStart: originalStart,
      previewDuration: originalDuration,
      previewSourceIn: originalSourceIn,
    },
    preview: {
      kind,
      clipId: item.id,
      trackId: hit.track.trackId,
      startFlicks: originalStart,
      durationFlicks: originalDuration,
    },
  };
}
