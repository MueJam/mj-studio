import { renderPlayheadOverlay, renderStaticTimeline } from "./canvas-renderer";
import { type TimecodeDomState, updateTimecodeDom } from "./timeline-canvas-helpers";
import type { TimelinePalette, TimelineRenderOptions, TimelineViewModel } from "./types";

export function executeTimelineRenderTick(params: {
  readonly canvas: HTMLCanvasElement;
  readonly backing: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D | null;
  readonly backingCtx: CanvasRenderingContext2D | null;
  readonly timecodeEl: HTMLElement | null;
  readonly timecodeState: TimecodeDomState;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly model: TimelineViewModel;
  readonly options: TimelineRenderOptions;
  readonly palette: TimelinePalette;
  readonly scrollLeftPx: number;
  readonly dragPreview: TimelineRenderOptions["dragPreview"];
  readonly snapGuideFlicks: number | null;
  readonly playheadFlicks: number;
  readonly staticDirty: boolean;
  readonly lastPlayheadFlicks: number;
}): { readonly staticDirty: boolean; readonly lastPlayheadFlicks: number } {
  const {
    canvas,
    backing,
    ctx,
    backingCtx,
    timecodeEl,
    timecodeState,
    widthPx,
    heightPx,
    model,
    options,
    palette,
    scrollLeftPx,
    dragPreview,
    snapGuideFlicks,
    playheadFlicks,
    staticDirty,
    lastPlayheadFlicks,
  } = params;
  updateTimecodeDom(timecodeState, canvas, timecodeEl, playheadFlicks, model);
  if (widthPx <= 0 || heightPx <= 0 || ctx === null || backingCtx === null)
    return { staticDirty, lastPlayheadFlicks };
  if (!staticDirty && playheadFlicks === lastPlayheadFlicks)
    return { staticDirty, lastPlayheadFlicks };
  const effective: TimelineRenderOptions = {
    ...options,
    scrollLeftPx,
    dragPreview,
    snapGuideFlicks,
  };
  if (staticDirty) {
    renderStaticTimeline(backingCtx, widthPx, heightPx, model, effective, palette);
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(backing, 0, 0);
  renderPlayheadOverlay(ctx, widthPx, heightPx, playheadFlicks, effective, palette);
  return { staticDirty: false, lastPlayheadFlicks: playheadFlicks };
}
