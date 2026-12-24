import type { MouseEvent } from "react";
import { hitTestClip } from "../timeline/timeline-geometry";
import type { TimelineViewModel } from "../timeline/types";

export interface TimelineContextClip {
  readonly id: string;
  readonly label: string;
}

export function resolveContextMenuClip(
  event: MouseEvent<HTMLCanvasElement>,
  canvas: HTMLCanvasElement | null,
  model: TimelineViewModel,
  zoomPxPerSec: number,
): TimelineContextClip | null {
  if (canvas === null) return null;
  const rect = canvas.getBoundingClientRect();
  const hit = hitTestClip({
    model,
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
    zoomPxPerSec,
    scrollLeftPx: 0,
  });
  if (hit === null || hit.item.kind !== "clip") return null;
  return { id: hit.item.id, label: hit.item.label };
}
