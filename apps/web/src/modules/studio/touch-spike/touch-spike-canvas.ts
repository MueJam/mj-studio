import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { SpikeClip, TouchSpikeState } from "./touch-spike-model";

interface ResolvedPalette {
  readonly bg: string;
  readonly track: string;
  readonly clip: string;
  readonly selected: string;
  readonly clipText: string;
  readonly rulerText: string;
  readonly playhead: string;
  readonly sansFont: string;
  readonly monoFont: string;
}

function resolvePalette(canvas: HTMLCanvasElement): ResolvedPalette {
  const style = getComputedStyle(canvas);
  return {
    bg: style.getPropertyValue("--color-paper-deep").trim(),
    track: style.getPropertyValue("--color-paper-raised").trim(),
    clip: style.getPropertyValue("--color-cairo-blue").trim(),
    selected: style.getPropertyValue("--color-iris").trim(),
    clipText: style.getPropertyValue("--color-on-iris").trim(),
    rulerText: style.getPropertyValue("--color-ink").trim(),
    playhead: style.getPropertyValue("--color-focus").trim(),
    sansFont: style.getPropertyValue("--font-sans").trim() || "sans-serif",
    monoFont: style.getPropertyValue("--font-mono").trim() || "monospace",
  };
}

export function spikeXToFlicks(xPx: number, widthPx: number, state: TouchSpikeState): number {
  if (widthPx <= 0) return 0;
  const visibleFlicks = state.durationFlicks / Math.max(0.25, state.zoom);
  const ratio = Math.max(0, Math.min(1, xPx / widthPx));
  return Math.round(ratio * visibleFlicks);
}

export function hitTestSpikeClip(
  xPx: number,
  widthPx: number,
  state: TouchSpikeState,
): SpikeClip | null {
  const flicks = spikeXToFlicks(xPx, widthPx, state);
  for (const clip of state.clips) {
    if (flicks >= clip.startFlicks && flicks <= clip.startFlicks + clip.durationFlicks) {
      return clip;
    }
  }
  return null;
}

function ensureCanvasSize(canvas: HTMLCanvasElement): {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly dpr: number;
} {
  const rect = canvas.getBoundingClientRect();
  const widthPx = Math.max(1, Math.round(rect.width || canvas.clientWidth || 320));
  const heightPx = Math.max(1, Math.round(rect.height || canvas.clientHeight || 112));
  const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const targetW = Math.round(widthPx * dpr);
  const targetH = Math.round(heightPx * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  return { widthPx, heightPx, dpr };
}

/**
 * Pure Canvas2D timeline renderer for the touch-feasibility spike.
 * Resolves colors and fonts strictly from Cairo Print CSS custom properties (contrast >= 9:1 on clip fills).
 */
export function drawTouchSpikeCanvas(
  canvas: HTMLCanvasElement,
  state: TouchSpikeState,
  resolveLabel: (clip: SpikeClip) => string = (clip) => clip.label,
): void {
  const { widthPx, heightPx, dpr } = ensureCanvasSize(canvas);
  const ctx = canvas.getContext("2d");
  if (ctx === null) return;
  const pal = resolvePalette(canvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, widthPx, heightPx);

  const visibleFlicks = Math.max(1, state.durationFlicks / Math.max(0.25, state.zoom));
  const laneTop = 28;
  const laneHeight = Math.max(36, heightPx - 44);
  ctx.fillStyle = pal.track;
  ctx.fillRect(0, laneTop, widthPx, laneHeight);

  for (const clip of state.clips) {
    const x = (clip.startFlicks / visibleFlicks) * widthPx;
    const w = Math.max(4, (clip.durationFlicks / visibleFlicks) * widthPx - 2);
    const isSelected = clip.id === state.selectedClipId;
    ctx.fillStyle = isSelected ? pal.selected : pal.clip;
    ctx.fillRect(x, laneTop + 4, w, laneHeight - 8);
    ctx.fillStyle = pal.clipText;
    ctx.font = `600 11px ${pal.sansFont}`;
    ctx.textBaseline = "middle";
    ctx.fillText(resolveLabel(clip), x + 8, laneTop + laneHeight * 0.5, Math.max(0, w - 16));
  }

  const secsVisible = Math.ceil(visibleFlicks / FLICKS_PER_SECOND);
  ctx.fillStyle = pal.rulerText;
  ctx.font = `500 10px ${pal.monoFont}`;
  ctx.textBaseline = "top";
  for (let s = 0; s <= secsVisible; s += Math.max(1, Math.floor(secsVisible / 6))) {
    const tx = ((s * FLICKS_PER_SECOND) / visibleFlicks) * widthPx;
    ctx.fillText(`${s}s`, tx + 2, 6);
  }

  const headX = Math.max(
    1,
    Math.min(widthPx - 1, (state.playheadFlicks / visibleFlicks) * widthPx),
  );
  ctx.fillStyle = pal.playhead;
  ctx.fillRect(headX - 1, 0, 2, heightPx);
}
