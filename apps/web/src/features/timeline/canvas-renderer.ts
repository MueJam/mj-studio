import { FLICKS_PER_SECOND, type TrackKind } from "@muejam/sdk";
import { formatSmpteTimecode, pickRulerStepSeconds } from "./time-format";
import { bookmarkColorHex } from "./timeline-bookmarks";
import { clipRectPx, TIMELINE_TRACK_HEIGHTS_PX, timelineCanvasHeightPx } from "./timeline-geometry";
import {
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

function timelineX(flicks: number, opts: TimelineRenderOptions): number {
  return (flicks / FLICKS_PER_SECOND) * opts.zoomPxPerSec - opts.scrollLeftPx;
}

function drawRuler(
  ctx: CanvasRenderingContext2D,
  widthPx: number,
  model: TimelineViewModel,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
): void {
  const rulerHeight = TIMELINE_RULER_HEIGHT_PX;
  ctx.fillStyle = palette.laneBg;
  ctx.fillRect(0, 0, widthPx, rulerHeight);
  ctx.strokeStyle = palette.border;
  ctx.beginPath();
  ctx.moveTo(0, rulerHeight - 0.5);
  ctx.lineTo(widthPx, rulerHeight - 0.5);
  ctx.stroke();

  const safeZoom = Math.max(1, opts.zoomPxPerSec);
  const stepSec = pickRulerStepSeconds(safeZoom);
  const stepFlicks = Math.max(1, Math.round(stepSec * FLICKS_PER_SECOND));
  const visibleStart = Math.max(0, Math.floor((opts.scrollLeftPx / safeZoom) * FLICKS_PER_SECOND));
  const firstTick = Math.floor(visibleStart / stepFlicks) * stepFlicks;
  const visibleEnd = ((widthPx + opts.scrollLeftPx) / safeZoom) * FLICKS_PER_SECOND;
  const maxFlicks = Math.max(model.durationFlicks, Math.ceil(visibleEnd));
  ctx.font = '11px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
  ctx.fillStyle = palette.textMuted;
  for (let f = firstTick; f <= maxFlicks; f += stepFlicks) {
    drawRulerTick(ctx, f, widthPx, model, opts, rulerHeight);
  }
  drawBookmarks(ctx, opts, palette, rulerHeight);
}

function drawRulerTick(
  ctx: CanvasRenderingContext2D,
  flicks: number,
  widthPx: number,
  model: TimelineViewModel,
  opts: TimelineRenderOptions,
  rulerHeight: number,
): void {
  const x = Math.round(timelineX(flicks, opts)) + 0.5;
  if (x < -20 || x > widthPx) return;
  if (x >= 0) {
    ctx.beginPath();
    ctx.moveTo(x, rulerHeight - 8);
    ctx.lineTo(x, rulerHeight);
    ctx.stroke();
  }
  ctx.fillText(formatSmpteTimecode(flicks, model.fpsNum, model.fpsDen), x + 4, 15);
}

function drawBookmarks(
  ctx: CanvasRenderingContext2D,
  opts: TimelineRenderOptions,
  _palette: TimelinePalette,
  rulerHeight: number,
): void {
  const bookmarks = opts.bookmarks ?? [];
  if (bookmarks.length === 0) return;
  for (const bookmark of bookmarks) {
    const x = Math.round(timelineX(bookmark.flicks, opts)) + 0.5;
    if (x < 0 || x > 100_000) continue;
    ctx.fillStyle = bookmarkColorHex(bookmark);
    ctx.beginPath();
    ctx.moveTo(x - 5, 0);
    ctx.lineTo(x + 5, 0);
    ctx.lineTo(x, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(x - 0.5, 0, 1, rulerHeight);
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

interface ClipDrawArgs {
  readonly track: TimelineTrackView;
  readonly item: TimelineItemView;
  readonly topY: number;
  readonly heightPx: number;
  readonly widthPx: number;
  readonly opts: TimelineRenderOptions;
  readonly palette: TimelinePalette;
}

function isClipSelected(item: TimelineItemView, opts: TimelineRenderOptions): boolean {
  if (opts.selectedClipIds !== undefined) return opts.selectedClipIds.includes(item.id);
  return opts.selectedClipId === item.id;
}

function drawClipLabel(
  ctx: CanvasRenderingContext2D,
  item: TimelineItemView,
  x: number,
  y: number,
  w: number,
  palette: TimelinePalette,
): void {
  ctx.fillStyle = palette.textPrimary;
  ctx.font = "11px system-ui, -apple-system, sans-serif";
  ctx.fillText(item.captionText ?? item.label, x, y, w);
}

function drawClipPill(ctx: CanvasRenderingContext2D, args: ClipDrawArgs): void {
  const { item, track, opts, palette, topY, heightPx, widthPx } = args;
  const rect = clipRectPx(item, topY, heightPx, opts.zoomPxPerSec, opts.scrollLeftPx);
  if (rect.x > widthPx || rect.x + rect.width < 0) return;
  const drawX = Math.max(1, rect.x + 1);
  const drawW = Math.max(2, Math.min(widthPx, rect.x + rect.width - 1) - drawX);
  ctx.globalAlpha = track.muted === true ? 0.55 : 1;
  ctx.fillStyle = item.kind === "gap" ? palette.gapFill : trackFillColor(track.kind, palette);
  ctx.beginPath();
  ctx.roundRect(drawX, rect.y, drawW, rect.height, 4);
  ctx.fill();
  const isSelected = isClipSelected(item, opts);
  ctx.strokeStyle = isSelected ? palette.selection : palette.border;
  ctx.lineWidth = isSelected ? 2 : 1;
  ctx.stroke();
  ctx.lineWidth = 1;
  if (item.peaks !== undefined) {
    drawItemPeaks(ctx, item.peaks, drawX + 2, rect.y, drawW - 4, rect.height, palette.textMuted);
  }
  if (drawW > 36) {
    drawClipLabel(
      ctx,
      item,
      drawX + 6,
      rect.y + Math.min(rect.height - 6, 15),
      drawW - 12,
      palette,
    );
  }
  if (isSelected && item.kind === "clip" && drawW >= 18) {
    drawTrimHandles(ctx, rect, drawX, drawW, palette);
  }
  ctx.globalAlpha = 1;
}

function drawTrimHandles(
  ctx: CanvasRenderingContext2D,
  rect: { readonly y: number; readonly height: number },
  drawX: number,
  drawW: number,
  palette: TimelinePalette,
): void {
  ctx.fillStyle = palette.selection;
  ctx.fillRect(drawX + 1, rect.y + 3, 3, rect.height - 6);
  ctx.fillRect(drawX + drawW - 4, rect.y + 3, 3, rect.height - 6);
}

function findPreviewTrackId(
  model: TimelineViewModel,
  preview: NonNullable<TimelineRenderOptions["dragPreview"]>,
  selectedClipId: string | null,
): string | null {
  if (preview.trackId !== undefined) return preview.trackId;
  const container = selectedClipId ?? preview.clipId;
  for (const track of model.tracks) {
    if (track.items.some((item) => item.id === container)) return track.trackId;
    if (track.items.some((item) => item.id === preview.clipId)) return track.trackId;
  }
  return null;
}

function trackTopY(model: TimelineViewModel, trackId: string): number | null {
  let topY = TIMELINE_RULER_HEIGHT_PX;
  for (const candidate of model.tracks) {
    if (candidate.trackId === trackId) return topY;
    topY += TIMELINE_TRACK_HEIGHTS_PX[candidate.kind];
  }
  return null;
}

function findOriginalItem(model: TimelineViewModel, clipId: string): TimelineItemView | undefined {
  for (const track of model.tracks) {
    const found = track.items.find((item) => item.id === clipId);
    if (found !== undefined) return found;
  }
  return undefined;
}

function drawDragPreview(
  ctx: CanvasRenderingContext2D,
  model: TimelineViewModel,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
  widthPx: number,
): void {
  const preview = opts.dragPreview;
  if (preview === null || preview === undefined) return;
  const trackId = findPreviewTrackId(model, preview, opts.selectedClipId);
  const track = model.tracks.find((candidate) => candidate.trackId === trackId);
  const topY = trackId === null ? null : trackTopY(model, trackId);
  const original = findOriginalItem(model, preview.clipId);
  if (track === undefined || topY === null || original === undefined) return;
  const previewItem: TimelineItemView = {
    ...original,
    startFlicks: preview.startFlicks ?? original.startFlicks,
    durationFlicks: preview.durationFlicks ?? original.durationFlicks,
  };
  const heightPx = TIMELINE_TRACK_HEIGHTS_PX[track.kind];
  const rect = clipRectPx(previewItem, topY, heightPx, opts.zoomPxPerSec, opts.scrollLeftPx);
  if (rect.x > widthPx || rect.x + rect.width < 0) return;
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.setLineDash([4, 3]);
  ctx.fillStyle = palette.selection;
  ctx.strokeStyle = palette.selection;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 4);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSnapGuide(
  ctx: CanvasRenderingContext2D,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
  heightPx: number,
): void {
  if (opts.snapGuideFlicks === null || opts.snapGuideFlicks === undefined) return;
  const x = Math.round(timelineX(opts.snapGuideFlicks, opts)) + 0.5;
  ctx.save();
  ctx.strokeStyle = palette.selection;
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, heightPx);
  ctx.stroke();
  ctx.restore();
}

function drawTrackLane(
  ctx: CanvasRenderingContext2D,
  track: TimelineTrackView,
  topY: number,
  heightPx: number,
  widthPx: number,
  opts: TimelineRenderOptions,
  palette: TimelinePalette,
): void {
  ctx.globalAlpha = track.hidden === true ? 0.35 : 1;
  ctx.fillStyle = palette.laneBg;
  ctx.fillRect(0, topY, widthPx, heightPx);
  ctx.globalAlpha = 1;
  if (track.hidden === true) return;
  for (const item of track.items) {
    drawClipPill(ctx, { track, item, topY, heightPx, widthPx, opts, palette });
  }
}

/** Draws static ruler, track lanes, bookmarks, clips, drag preview and snap guide. */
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
    const h = TIMELINE_TRACK_HEIGHTS_PX[track.kind];
    drawTrackLane(ctx, track, y, h, widthPx, opts, palette);
    y += h;
    ctx.strokeStyle = palette.border;
    ctx.beginPath();
    ctx.moveTo(0, y - 0.5);
    ctx.lineTo(widthPx, y - 0.5);
    ctx.stroke();
  }
  drawDragPreview(ctx, model, opts, palette, widthPx);
  drawSnapGuide(ctx, opts, palette, heightPx);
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
  const x = timelineX(playheadFlicks, opts);
  if (x < 0 || x > widthPx) return;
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

export function timelineHeightPx(model: TimelineViewModel): number {
  return timelineCanvasHeightPx(model.tracks);
}
