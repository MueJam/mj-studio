import { getArtworkImage } from "./timeline-artwork-cache";
import { getFilmstripFrame } from "./timeline-filmstrip-cache";
import type {
  TimelineArtwork,
  TimelineItemView,
  TimelinePalette,
  TimelineRenderOptions,
} from "./types";

export interface ArtworkDrawArgs {
  readonly item: TimelineItemView;
  readonly opts: TimelineRenderOptions;
  readonly palette: TimelinePalette;
  readonly anchorX: number;
  readonly anchorW: number;
  readonly drawX: number;
  readonly drawY: number;
  readonly drawW: number;
  readonly drawH: number;
}

export interface ArtworkDrawResult {
  readonly labelInsetPx: number;
  readonly labelColor: string;
}

function resolveArtwork(
  item: TimelineItemView,
  opts: TimelineRenderOptions,
): TimelineArtwork | undefined {
  const map = opts.artwork;
  if (map === undefined) return undefined;
  return map[item.sourceId ?? item.id] ?? map[item.id];
}

function overlineGradient(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const gradient = ctx.createLinearGradient(0, y, 0, y + h);
  gradient.addColorStop(0, "rgba(6, 9, 13, 0.72)");
  gradient.addColorStop(0.5, "rgba(6, 9, 13, 0.16)");
  gradient.addColorStop(1, "rgba(6, 9, 13, 0.02)");
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, w, h);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Draws a true time-sampled filmstrip: each tile maps its horizontal position to the source time
 * and requests a frame from the lazy strip cache. While frames decode it falls back to the poster.
 */
interface TileSourceContext {
  readonly artwork: TimelineArtwork | undefined;
  readonly poster: HTMLImageElement | null;
  readonly tileW: number;
  readonly anchorX: number;
  readonly anchorW: number;
}

function tileSourceFor(
  ctxInfo: TileSourceContext,
  args: ArtworkDrawArgs,
  tileX: number,
): CanvasImageSource | null {
  const { artwork, poster, tileW, anchorX, anchorW } = ctxInfo;
  const sourceUrl = artwork?.kind === "video" ? artwork.sourceUrl : undefined;
  const sourceDurationFlicks = artwork?.sourceDurationFlicks ?? args.item.durationFlicks;
  if (sourceUrl === undefined || sourceDurationFlicks <= 0) return poster;
  const centerFraction = clamp01((tileX + tileW * 0.5 - anchorX) / Math.max(1, anchorW));
  const sourceFlicks =
    (args.item.sourceInFlicks ?? 0) +
    centerFraction * args.item.durationFlicks * (args.item.speedMultiplier ?? 1);
  return (
    getFilmstripFrame(
      sourceUrl,
      artwork?.sourceBlob,
      sourceDurationFlicks,
      sourceFlicks / sourceDurationFlicks,
    ) ?? poster
  );
}

function posterAspect(poster: HTMLImageElement | null): number {
  if (poster === null || poster.naturalWidth <= 0 || poster.naturalHeight <= 0) return 16 / 9;
  return poster.naturalWidth / poster.naturalHeight;
}

function drawFilmstrip(
  ctx: CanvasRenderingContext2D,
  poster: HTMLImageElement | null,
  artwork: TimelineArtwork | undefined,
  args: ArtworkDrawArgs,
): boolean {
  const { anchorX, anchorW, drawX, drawY, drawW, drawH } = args;
  const tileW = Math.max(56, Math.min(144, drawH * posterAspect(poster)));
  const first = anchorX + Math.floor((drawX - anchorX) / tileW) * tileW;
  const sourceContext: TileSourceContext = { artwork, poster, tileW, anchorX, anchorW };
  let drewAny = false;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(drawX, drawY, drawW, drawH, 5);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  for (let tileX = first; tileX < drawX + drawW; tileX += tileW) {
    const source = tileSourceFor(sourceContext, args, tileX);
    if (source === null) continue;
    ctx.drawImage(source, tileX, drawY, tileW, drawH);
    drewAny = true;
  }
  if (drewAny) overlineGradient(ctx, drawX, drawY, drawW, drawH);
  ctx.restore();
  return drewAny;
}

function drawSingleImage(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  args: ArtworkDrawArgs,
): void {
  const { drawX, drawY, drawW, drawH } = args;
  const sw = Math.max(1, image.naturalWidth);
  const sh = Math.max(1, image.naturalHeight);
  const scale = Math.max(drawW / sw, drawH / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(drawX, drawY, drawW, drawH, 5);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.drawImage(image, drawX + (drawW - dw) * 0.5, drawY + (drawH - dh) * 0.5, dw, dh);
  overlineGradient(ctx, drawX, drawY, drawW, drawH);
  ctx.restore();
}

function syntheticPeaks(item: TimelineItemView, count: number): number[] {
  let seed = 2166136261;
  for (let index = 0; index < item.id.length; index += 1) {
    seed ^= item.id.charCodeAt(index);
    seed = Math.imul(seed, 16777619);
  }
  const peaks: number[] = [];
  for (let index = 0; index < count; index += 1) {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489917);
    const wave = 0.42 + 0.34 * Math.abs(Math.sin(index * 0.42 + (seed & 7)));
    const grain = ((seed >>> 8) & 255) / 255;
    peaks.push(Math.min(1, Math.max(0.12, wave * 0.72 + grain * 0.32)));
  }
  return peaks;
}

function drawWaveform(
  ctx: CanvasRenderingContext2D,
  peaks: readonly number[],
  args: ArtworkDrawArgs,
): void {
  const { drawX, drawY, drawW, drawH, palette } = args;
  const usableW = drawW - 8;
  if (usableW < 8) return;
  const barCount = Math.max(10, Math.min(240, Math.floor(usableW / 4)));
  const step = usableW / barCount;
  const midY = drawY + drawH * 0.58;
  const maxH = drawH * 0.62;
  ctx.save();
  ctx.fillStyle = palette.textMuted;
  ctx.globalAlpha *= 0.82;
  for (let index = 0; index < barCount; index += 1) {
    const position = (index / Math.max(1, barCount - 1)) * Math.max(1, peaks.length - 1);
    const leftIndex = Math.floor(position);
    const rightIndex = Math.min(peaks.length - 1, leftIndex + 1);
    const mix = position - leftIndex;
    const left = peaks[leftIndex] ?? 0.25;
    const right = peaks[rightIndex] ?? left;
    const amplitude = Math.min(1, Math.max(0.06, left + (right - left) * mix));
    const barHeight = Math.max(2, amplitude * maxH);
    ctx.fillRect(
      drawX + 4 + index * step,
      midY - barHeight * 0.5,
      Math.max(1.5, step - 1.4),
      barHeight,
    );
  }
  ctx.restore();
}

function drawCaptionBadge(ctx: CanvasRenderingContext2D, args: ArtworkDrawArgs): void {
  const { drawX, drawY, drawH, palette } = args;
  const size = 14;
  const x = drawX + 6;
  const y = drawY + Math.max(4, (drawH - size) * 0.5 - 1);
  ctx.save();
  ctx.fillStyle = palette.textPrimary;
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 3.5);
  ctx.fill();
  ctx.fillStyle = palette.laneBg;
  ctx.font = "700 10px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("T", x + size * 0.5, y + size * 0.5 + 0.5);
  ctx.restore();
}

const DEFAULT_LABEL: ArtworkDrawResult = { labelInsetPx: 0, labelColor: "#f5f8fb" };

function drawVisualArtwork(
  ctx: CanvasRenderingContext2D,
  args: ArtworkDrawArgs,
): ArtworkDrawResult | null {
  const { item, opts, palette } = args;
  const artwork = resolveArtwork(item, opts);
  const url = artwork?.thumbnailUrl;
  const image = url !== undefined ? getArtworkImage(url) : null;
  if (artwork?.kind === "image" && image !== null) {
    drawSingleImage(ctx, image, args);
    return { labelInsetPx: 0, labelColor: "#f5f8fb" };
  }
  const filmstripCapable =
    artwork?.kind === "video" || item.mediaKind === "video" || image !== null;
  if (!filmstripCapable) return null;
  const drew = drawFilmstrip(ctx, image, artwork, args);
  return drew ? DEFAULT_LABEL : { labelInsetPx: 0, labelColor: palette.textPrimary };
}

/** Draws rich, cache-friendly clip art (filmstrip, waveform, or caption badge). */
export function drawClipArtwork(
  ctx: CanvasRenderingContext2D,
  args: ArtworkDrawArgs,
): ArtworkDrawResult {
  const { item, palette } = args;
  const base: ArtworkDrawResult = { labelInsetPx: 0, labelColor: palette.textPrimary };
  if (item.kind !== "clip") return base;
  if (item.mediaKind === "audio") {
    const peaks =
      item.peaks !== undefined && item.peaks.length > 0 ? item.peaks : syntheticPeaks(item, 64);
    drawWaveform(ctx, peaks, args);
    return base;
  }
  if (item.mediaKind === "caption") {
    drawCaptionBadge(ctx, args);
    return { labelInsetPx: 21, labelColor: palette.textPrimary };
  }
  return drawVisualArtwork(ctx, args) ?? base;
}
