import { FLICKS_PER_SECOND, type TrackKind } from "@muejam/sdk";
import { flicksToCanvasX, formatSmpteTimecode, pickRulerStepSeconds } from "./time-format";
import {
  TIMELINE_LABEL_COL_WIDTH_PX,
  TIMELINE_RULER_HEIGHT_PX,
  type TimelineItemView,
  type TimelinePalette,
  type TimelineRenderOptions,
  type TimelineTrackView,
  type TimelineViewModel,
} from "./types";

export function readTimelinePalette(element: Element): TimelinePalette {
  const cs = getComputedStyle(element);
  const get = (name: string, fallback: string): string => {
    const val = cs.getPropertyValue(name).trim();
    return val.length > 0 ? val : fallback;
  };
  return {
    canvasBg: get("--bg-canvas", "#121110"),
    laneBg: get("--bg-surface", "#1b1a18"),
    border: get("--border-hair", "#383532"),
    textPrimary: get("--text-primary", "#f2efe9"),
    textMuted: get("--text-muted", "#a8a29a"),
    playhead: get("--accent-clay", "#e37444"),
    selection: get("--accent-cobalt", "#6da0d4"),
    trackMain: get("--track-main", "#2d4359"),
    trackOverlay: get("--track-overlay", "#4a3759"),
    trackAudio: get("--track-audio", "#1f4c39"),
    trackCaption: get("--track-caption", "#59431f"),
    gapFill: get("--bg-elevated", "#262422"),
  };
}

function trackHeightPx(kind: TrackKind): number {
  switch (kind) {
    case "main":
      return 48;
    case "overlay":
      return 36;
    case "audio":
      return 32;
    case "caption":
      return 28;
  }
}

function trackFillColor(kind: TrackKind, palette: TimelinePalette): string {
  switch (kind) {
    case "main":
      return palette.trackMain;
    case "overlay":
      return palette.trackOverlay;
    case "audio":
      return palette.trackAudio;
    case "caption":
      return palette.trackCaption;
  }
}

function drawRuler(
  ctx: CanvasRenderingContext2D,
  widthPx: number,
  model: TimelineViewModel,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
): void {
  ctx.fillStyle = palette.laneBg;
  ctx.fillRect(0, 0, widthPx, TIMELINE_RULER_HEIGHT_PX);
  ctx.strokeStyle = palette.border;
  ctx.beginPath();
  ctx.moveTo(0, TIMELINE_RULER_HEIGHT_PX - 0.5);
  ctx.lineTo(widthPx, TIMELINE_RULER_HEIGHT_PX - 0.5);
  ctx.stroke();

  const safeZoom = Math.max(1, opts.zoomPxPerSec);
  const stepSec = pickRulerStepSeconds(safeZoom);
  const stepFlicks = Math.max(1, Math.round(stepSec * FLICKS_PER_SECOND));
  const visibleStartFlicks = Math.max(
    0,
    Math.floor((opts.scrollLeftPx / safeZoom) * FLICKS_PER_SECOND),
  );
  const firstTickFlicks = Math.floor(visibleStartFlicks / stepFlicks) * stepFlicks;
  const maxFlicks = Math.max(
    model.durationFlicks,
    Math.ceil(((widthPx + opts.scrollLeftPx) / safeZoom) * FLICKS_PER_SECOND),
  );
  ctx.font = '11px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
  ctx.fillStyle = palette.textMuted;
  for (let f = firstTickFlicks; f <= maxFlicks; f += stepFlicks) {
    const x = Math.round(flicksToCanvasX(f, safeZoom, opts.scrollLeftPx)) + 0.5;
    if (x < TIMELINE_LABEL_COL_WIDTH_PX) continue;
    if (x > widthPx) break;
    ctx.beginPath();
    ctx.moveTo(x, TIMELINE_RULER_HEIGHT_PX - 8);
    ctx.lineTo(x, TIMELINE_RULER_HEIGHT_PX);
    ctx.stroke();
    ctx.fillText(formatSmpteTimecode(f, model.fpsNum, model.fpsDen), x + 4, 15);
  }
}

function drawItemPeaks(
  ctx: CanvasRenderingContext2D,
  peaks: readonly number[],
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  if (peaks.length === 0 || w < 6) return;
  ctx.fillStyle = color;
  const midY = y + h * 0.5;
  const step = Math.max(2, w / peaks.length);
  for (let i = 0; i < peaks.length; i += 1) {
    const barX = x + i * step;
    if (barX > x + w - 2) break;
    const amp = Math.min(1, Math.max(0.05, peaks[i] ?? 0));
    const barH = amp * (h * 0.6);
    ctx.fillRect(barX, midY - barH * 0.5, 1.5, barH);
  }
}

function drawTrackItem(
  ctx: CanvasRenderingContext2D,
  item: TimelineItemView,
  track: TimelineTrackView,
  topY: number,
  heightPx: number,
  widthPx: number,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
): void {
  const x0 = flicksToCanvasX(item.startFlicks, opts.zoomPxPerSec, opts.scrollLeftPx);
  const x1 = flicksToCanvasX(
    item.startFlicks + item.durationFlicks,
    opts.zoomPxPerSec,
    opts.scrollLeftPx,
  );
  if (x1 < TIMELINE_LABEL_COL_WIDTH_PX || x0 > widthPx) return;
  const drawX = Math.max(TIMELINE_LABEL_COL_WIDTH_PX + 1, x0 + 1);
  const drawW = Math.max(2, Math.min(widthPx, x1 - 1) - drawX);
  const drawY = topY + 4;
  const drawH = heightPx - 8;

  ctx.fillStyle = item.kind === "gap" ? palette.gapFill : trackFillColor(track.kind, palette);
  ctx.beginPath();
  ctx.roundRect(drawX, drawY, drawW, drawH, 4);
  ctx.fill();

  const isSelected = item.id === opts.selectedClipId;
  ctx.strokeStyle = isSelected ? palette.selection : palette.border;
  ctx.lineWidth = isSelected ? 2 : 1;
  ctx.stroke();
  ctx.lineWidth = 1;

  if (item.peaks !== undefined) {
    drawItemPeaks(ctx, item.peaks, drawX + 2, drawY, drawW - 4, drawH, palette.textMuted);
  }
  if (drawW > 36) {
    ctx.fillStyle = palette.textPrimary;
    ctx.font = "11px system-ui, -apple-system, sans-serif";
    ctx.fillText(item.label, drawX + 6, drawY + Math.min(drawH - 6, 15), drawW - 12);
  }
}

/** Draws static ruler, track labels, and clip pills onto the backing canvas. */
export function renderStaticTimeline(
  ctx: CanvasRenderingContext2D,
  widthPx: number,
  heightPx: number,
  model: TimelineViewModel,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
): void {
  if (widthPx <= 0 || heightPx <= 0) return;
  ctx.clearRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, widthPx, heightPx);
  drawRuler(ctx, widthPx, model, opts, palette);

  let y = TIMELINE_RULER_HEIGHT_PX;
  for (const track of model.tracks) {
    const h = trackHeightPx(track.kind);
    ctx.fillStyle = palette.laneBg;
    ctx.fillRect(0, y, TIMELINE_LABEL_COL_WIDTH_PX, h);
    ctx.fillStyle = palette.textMuted;
    ctx.font = "600 11px system-ui, -apple-system, sans-serif";
    ctx.fillText(track.label, 10, y + h * 0.5 + 4, TIMELINE_LABEL_COL_WIDTH_PX - 16);

    for (const item of track.items) {
      drawTrackItem(ctx, item, track, y, h, widthPx, opts, palette);
    }

    y += h;
    ctx.strokeStyle = palette.border;
    ctx.beginPath();
    ctx.moveTo(0, y - 0.5);
    ctx.lineTo(widthPx, y - 0.5);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.border;
  ctx.beginPath();
  ctx.moveTo(TIMELINE_LABEL_COL_WIDTH_PX - 0.5, 0);
  ctx.lineTo(TIMELINE_LABEL_COL_WIDTH_PX - 0.5, heightPx);
  ctx.stroke();
}

/** Draws only the playhead needle overlay onto the live foreground canvas. */
export function renderPlayheadOverlay(
  ctx: CanvasRenderingContext2D,
  widthPx: number,
  heightPx: number,
  playheadFlicks: number,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
): void {
  if (widthPx <= 0 || heightPx <= 0) return;
  const x = flicksToCanvasX(playheadFlicks, opts.zoomPxPerSec, opts.scrollLeftPx);
  if (x < TIMELINE_LABEL_COL_WIDTH_PX || x > widthPx) return;
  ctx.strokeStyle = palette.playhead;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, heightPx);
  ctx.stroke();

  ctx.fillStyle = palette.playhead;
  ctx.beginPath();
  ctx.moveTo(x - 5, 0);
  ctx.lineTo(x + 5, 0);
  ctx.lineTo(x, 8);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1;
}
