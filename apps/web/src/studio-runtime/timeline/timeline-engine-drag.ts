import { canvasFlicksAtX } from "./timeline-canvas-helpers";
import {
  buildDragContext,
  computeMovePreview,
  computeTrimPreview,
  type DragState,
} from "./timeline-drag";
import { computePanScroll, computePointerZoom, type TimelineWheelContext } from "./timeline-wheel";
import type {
  TimelineDragPreview,
  TimelineInteractionCallbacks,
  TimelineRenderOptions,
  TimelineViewModel,
} from "./types";

export function dispatchWheelEvent(
  event: WheelEvent,
  context: TimelineWheelContext,
  commitScroll: (nextScroll: number, zoomPxPerSec?: number) => void,
  callbacks: TimelineInteractionCallbacks,
): void {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    const next = computePointerZoom(context, event);
    if (next === null) return;
    commitScroll(next.nextScroll, next.nextZoom);
    callbacks.onZoomAtPointer?.(next.nextZoom, next.nextScroll);
    return;
  }
  const nextScroll = computePanScroll(context, event);
  if (nextScroll === null) return;
  event.preventDefault();
  commitScroll(nextScroll);
  callbacks.onScrollChange?.(nextScroll);
}

export function evaluateDragMove(params: {
  readonly model: TimelineViewModel;
  readonly options: TimelineRenderOptions;
  readonly playheadFlicks: number;
  readonly scrollLeftPx: number;
  readonly drag: DragState;
  readonly x: number;
  readonly y: number;
}): { readonly preview: TimelineDragPreview | null; readonly guideFlicks: number | null } {
  const { model, options, playheadFlicks, scrollLeftPx, drag, x, y } = params;
  const context = buildDragContext({
    model,
    options,
    playheadFlicks,
    scrollLeftPx,
    drag,
    x,
    y,
    flicksAtPointer: canvasFlicksAtX(x, options.zoomPxPerSec, scrollLeftPx, model.durationFlicks),
  });
  return drag.kind === "move"
    ? computeMovePreview(drag, context)
    : computeTrimPreview(drag, context, drag.kind);
}
