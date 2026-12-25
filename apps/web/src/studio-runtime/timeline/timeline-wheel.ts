import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { canvasMaxScrollPx, localPointerPoint } from "./timeline-canvas-helpers";
import { clampTimelineZoomPxPerSec, type TimelineViewModel } from "./types";

export interface TimelineWheelContext {
  readonly canvas: HTMLCanvasElement;
  readonly model: TimelineViewModel;
  readonly widthPx: number;
  readonly scrollLeftPx: number;
  readonly zoomPxPerSec: number;
  readonly wheelZoomPxPerSec: number | null;
}

export interface PointerZoomResult {
  readonly nextZoom: number;
  readonly nextScroll: number;
}

/** Ctrl/Cmd + wheel or trackpad pinch: zoom continuously around the pointer position. */
export function computePointerZoom(
  p: TimelineWheelContext,
  event: WheelEvent,
): PointerZoomResult | null {
  const { x } = localPointerPoint(p.canvas, event);
  const rawDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  if (rawDelta === 0) return null;
  const delta = event.deltaMode === 1 ? rawDelta * 16 : rawDelta;
  const currentZoom = Math.max(1, p.wheelZoomPxPerSec ?? p.zoomPxPerSec);
  const nextZoom = clampTimelineZoomPxPerSec(currentZoom * Math.exp(-delta * 0.0018));
  if (nextZoom === currentZoom) return null;
  const anchorFlicks = (Math.max(0, x + p.scrollLeftPx) / currentZoom) * FLICKS_PER_SECOND;
  const unclampedScroll = (anchorFlicks / FLICKS_PER_SECOND) * nextZoom - x;
  const maxScroll = canvasMaxScrollPx(p.model, p.widthPx, nextZoom);
  return { nextZoom, nextScroll: Math.min(maxScroll, Math.max(0, unclampedScroll)) };
}

/** Shift + wheel or horizontal trackpad pan returns the clamped next scroll, or null if ignored. */
export function computePanScroll(p: TimelineWheelContext, event: WheelEvent): number | null {
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (!event.shiftKey && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return null;
  const maxScroll = canvasMaxScrollPx(p.model, p.widthPx, p.zoomPxPerSec);
  return Math.min(maxScroll, Math.max(0, p.scrollLeftPx + delta));
}
