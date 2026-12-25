import { FLICKS_PER_MS } from "@muejam/media-engine/playback";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import { computeFitBox, type StageMediaCache } from "./stage-media-cache";
import { selectActiveVisualClips } from "./stage-playback-helpers";
import type { StudioMediaBinItem } from "./types";

function findBinForItem(
  binItems: readonly StudioMediaBinItem[],
  item: TimelineItemView,
): StudioMediaBinItem | undefined {
  if (item.sourceId !== undefined) {
    const bySource = binItems.find((b) => b.id === item.sourceId);
    if (bySource !== undefined) return bySource;
  }
  if (item.assetId !== undefined && item.assetId.length > 0) {
    const byAsset = binItems.find((b) => b.assetId === item.assetId);
    if (byAsset !== undefined) return byAsset;
  }
  return binItems.find((b) => b.title === item.label);
}

function drawCaptionFallback(ctx: CanvasRenderingContext2D, item: TimelineItemView): void {
  const sizePx = Math.round(item.captionFontSizePx ?? 36);
  ctx.font = `600 ${sizePx}px ${item.captionFontFamily ?? "system-ui"}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f6f0e6";
  ctx.fillText(item.captionText ?? item.label, 0, 0);
}

function drawBoxFallback(
  ctx: CanvasRenderingContext2D,
  label: string,
  mediaKind: TimelineItemView["mediaKind"],
  rw: number,
  rh: number,
  canvasWidthPx: number,
  canvasHeightPx: number,
): void {
  const left = -rw * 0.5;
  const top = -rh * 0.5;
  const palette =
    mediaKind === "image" ? ["#2b2350", "#151428", "#0c0d18"] : ["#1d3348", "#111d2c", "#090e15"];
  const grad = ctx.createLinearGradient(left, top, left + rw, top + rh);
  grad.addColorStop(0, palette[0] ?? "#1d3348");
  grad.addColorStop(0.55, palette[1] ?? "#111d2c");
  grad.addColorStop(1, palette[2] ?? "#090e15");
  ctx.fillStyle = grad;
  ctx.fillRect(left, top, rw, rh);
  const shortSidePx = Math.min(canvasWidthPx, canvasHeightPx);
  const titlePx = Math.max(20, Math.round(shortSidePx * 0.046));
  const subPx = Math.max(11, Math.round(shortSidePx * 0.0165));
  const padPx = Math.max(16, Math.round(shortSidePx * 0.032));
  const maxTextW = Math.max(80, rw - padPx * 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#f5f8fb";
  ctx.font = `650 ${titlePx}px system-ui, sans-serif`;
  ctx.fillText(label, left + padPx, top + rh - padPx - subPx * 1.75, maxTextW);
  ctx.fillStyle = "rgba(214, 228, 240, 0.72)";
  ctx.font = `500 ${subPx}px system-ui, sans-serif`;
  ctx.fillText(
    "Import media and drag it here to preview frames",
    left + padPx,
    top + rh - padPx,
    maxTextW,
  );
}

function drawVisualFallback(
  ctx: CanvasRenderingContext2D,
  mediaCache: StageMediaCache,
  binItems: readonly StudioMediaBinItem[],
  item: TimelineItemView,
  flicks: number,
  isPlaying: boolean,
  w: number,
  h: number,
): void {
  const t = item.transform;
  const bin = findBinForItem(binItems, item);
  const drawable = mediaCache.getDrawable(item, bin, flicks, isPlaying);
  if (drawable !== null) {
    const fit = computeFitBox(drawable.width, drawable.height, w, h, t?.fitMode ?? "contain");
    ctx.drawImage(
      drawable.source,
      -fit.w * (t?.scale.x ?? 1) * 0.5,
      -fit.h * (t?.scale.y ?? 1) * 0.5,
      fit.w * (t?.scale.x ?? 1),
      fit.h * (t?.scale.y ?? 1),
    );
    return;
  }
  drawBoxFallback(
    ctx,
    bin?.title ?? item.label,
    item.mediaKind,
    w * Math.abs(t?.scale.x ?? 1),
    h * Math.abs(t?.scale.y ?? 1),
    w,
    h,
  );
}

function buildFallbackRenderKey(
  isPlaying: boolean,
  flicks: number,
  ordered: readonly { readonly item: TimelineItemView }[],
): string {
  const parts = ordered.map(({ item }) => {
    const t = item.transform;
    const x = t?.positionNorm.xNorm.toFixed(3) ?? "";
    const o = t?.opacityNorm.toFixed(2) ?? "";
    return `${item.id}:${x}:${o}:${item.captionText ?? ""}`;
  });
  return `${isPlaying ? "P" : "S"}:${Math.floor(flicks / (FLICKS_PER_MS * 16))}:${parts.join("|")}`;
}

function drawOrderedFallbackItem(
  ctx: CanvasRenderingContext2D,
  mediaCache: StageMediaCache,
  binItems: readonly StudioMediaBinItem[],
  item: TimelineItemView,
  flicks: number,
  isPlaying: boolean,
  w: number,
  h: number,
): void {
  const t = item.transform;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, t?.opacityNorm ?? 1));
  ctx.translate((t?.positionNorm.xNorm ?? 0.5) * w, (t?.positionNorm.yNorm ?? 0.5) * h);
  ctx.rotate(t?.rotationRad ?? 0);
  if (item.mediaKind === "caption") drawCaptionFallback(ctx, item);
  else drawVisualFallback(ctx, mediaCache, binItems, item, flicks, isPlaying, w, h);
  ctx.restore();
}

export function renderStage2dFallback(params: {
  readonly ctx: CanvasRenderingContext2D;
  readonly canvas: HTMLCanvasElement;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly mediaCache: StageMediaCache;
  readonly flicks: number;
  readonly isPlaying: boolean;
  readonly lastDrawnKey: string;
}): string {
  const { ctx, canvas, model, binItems, mediaCache, flicks, isPlaying, lastDrawnKey } = params;
  if (!isPlaying) mediaCache.pauseAll();
  const active = selectActiveVisualClips(model, flicks);
  const rank = (k: string) => (k === "main" ? 0 : k === "overlay" ? 1 : 2);
  const ordered = [...active].sort((a, b) => rank(a.track.kind) - rank(b.track.kind));
  const key = buildFallbackRenderKey(isPlaying, flicks, ordered);
  if (!isPlaying && key === lastDrawnKey) return lastDrawnKey;
  const w = canvas.width;
  const h = canvas.height;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#111113";
  ctx.fillRect(0, 0, w, h);
  for (const { item } of ordered) {
    drawOrderedFallbackItem(ctx, mediaCache, binItems, item, flicks, isPlaying, w, h);
  }
  return key;
}
