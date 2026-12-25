import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { effectivePxPerSec, flicksToXLtr } from "./gesture-math";
import {
  MOBILE_LANE_HEIGHT_PX,
  MOBILE_RULER_HEIGHT_PX,
  type TouchClipBounds,
  type TouchTimelineMetrics,
} from "./gesture-types";

export interface MobileCanvasPalette {
  readonly bg: string;
  readonly lane: string;
  readonly border: string;
  readonly clip: string;
  readonly selected: string;
  readonly clipText: string;
  readonly rulerText: string;
  readonly playhead: string;
  readonly monoFont: string;
}

/** Reads design-token CSS variables once per mount/theme change (never inside `rAF`). */
export function readMobileCanvasPalette(el: HTMLElement): MobileCanvasPalette {
  const cs = getComputedStyle(el);
  return {
    bg: cs.getPropertyValue("--color-paper-deep").trim(),
    lane: cs.getPropertyValue("--color-paper-raised").trim(),
    border: cs.getPropertyValue("--color-border-subtle").trim(),
    clip: cs.getPropertyValue("--color-cairo-blue").trim(),
    selected: cs.getPropertyValue("--color-iris").trim(),
    clipText: cs.getPropertyValue("--color-on-iris").trim(),
    rulerText: cs.getPropertyValue("--color-ink").trim(),
    playhead: cs.getPropertyValue("--color-focus").trim(),
    monoFont: cs.getPropertyValue("--font-mono").trim() || "monospace",
  };
}

function drawRuler(
  ctx: CanvasRenderingContext2D,
  widthPx: number,
  metrics: TouchTimelineMetrics,
  palette: MobileCanvasPalette,
): void {
  ctx.fillStyle = palette.lane;
  ctx.fillRect(0, 0, widthPx, MOBILE_RULER_HEIGHT_PX);
  ctx.fillStyle = palette.rulerText;
  ctx.font = `600 10px ${palette.monoFont}`;
  const pps = effectivePxPerSec(metrics);
  const stepSec = pps < 28 ? 5 : pps < 64 ? 2 : 1;
  const maxSec = Math.ceil(metrics.durationFlicks / FLICKS_PER_SECOND);
  for (let sec = 0; sec <= maxSec; sec += stepSec) {
    const x = flicksToXLtr(sec * FLICKS_PER_SECOND, metrics);
    if (x < -30 || x > widthPx + 30) continue;
    ctx.fillRect(Math.round(x), MOBILE_RULER_HEIGHT_PX - 6, 1, 6);
    ctx.fillText(`${sec}s`, Math.round(x) + 3, 13);
  }
}

function drawClips(
  ctx: CanvasRenderingContext2D,
  widthPx: number,
  clips: readonly TouchClipBounds[],
  selectedClipId: string | null,
  metrics: TouchTimelineMetrics,
  palette: MobileCanvasPalette,
): void {
  for (const clip of clips) {
    const xStart = flicksToXLtr(clip.startFlicks, metrics);
    const xEnd = flicksToXLtr(clip.startFlicks + clip.durationFlicks, metrics);
    if (xEnd < 0 || xStart > widthPx) continue;
    const y = MOBILE_RULER_HEIGHT_PX + clip.trackIndex * MOBILE_LANE_HEIGHT_PX + 4;
    const h = MOBILE_LANE_HEIGHT_PX - 8;
    const w = Math.max(8, xEnd - xStart);
    const isSel = clip.clipId === selectedClipId;
    ctx.fillStyle = isSel ? palette.selected : palette.clip;
    ctx.fillRect(xStart, y, w, h);
    if (isSel) {
      ctx.fillStyle = palette.clipText;
      ctx.fillRect(xStart + 2, y + 6, 4, h - 12);
      ctx.fillRect(xStart + w - 6, y + 6, 4, h - 12);
    }
  }
}

export function drawMobileTimeline(params: {
  readonly ctx: CanvasRenderingContext2D;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly trackCount: number;
  readonly clips: readonly TouchClipBounds[];
  readonly selectedClipId: string | null;
  readonly playheadFlicks: number;
  readonly metrics: TouchTimelineMetrics;
  readonly palette: MobileCanvasPalette;
}): void {
  const {
    ctx,
    widthPx,
    heightPx,
    trackCount,
    clips,
    selectedClipId,
    playheadFlicks,
    metrics,
    palette,
  } = params;
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, widthPx, heightPx);
  drawRuler(ctx, widthPx, metrics, palette);
  for (let i = 0; i < trackCount; i += 1) {
    const y = MOBILE_RULER_HEIGHT_PX + i * MOBILE_LANE_HEIGHT_PX;
    ctx.fillStyle = palette.lane;
    ctx.fillRect(0, y + 2, widthPx, MOBILE_LANE_HEIGHT_PX - 4);
  }
  drawClips(ctx, widthPx, clips, selectedClipId, metrics, palette);
  const px = flicksToXLtr(playheadFlicks, metrics);
  if (px >= -2 && px <= widthPx + 2) {
    ctx.fillStyle = palette.playhead;
    ctx.fillRect(Math.round(px) - 1, 0, 2, heightPx);
  }
}
