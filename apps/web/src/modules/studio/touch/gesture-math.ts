import { FLICKS_PER_SECOND } from "@muejam/sdk";
import {
  MAX_MOBILE_DPR,
  MAX_MOBILE_ZOOM,
  MIN_MOBILE_ZOOM,
  MOBILE_LANE_HEIGHT_PX,
  MOBILE_RULER_HEIGHT_PX,
  type TouchClipBounds,
  type TouchHitResult,
  type TouchPoint,
  type TouchTimelineMetrics,
  TRIM_HANDLE_HIT_PX,
} from "./gesture-types";

/** Caps device pixel ratio to `[1, 2]` to avoid 3x/4x mobile canvas memory explosion. */
export function capMobileDpr(rawDpr: number): number {
  if (!Number.isFinite(rawDpr) || rawDpr <= 1) return 1;
  return Math.min(MAX_MOBILE_DPR, rawDpr);
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(MIN_MOBILE_ZOOM, Math.min(MAX_MOBILE_ZOOM, Math.round(zoom * 100) / 100));
}

export function effectivePxPerSec(metrics: TouchTimelineMetrics): number {
  return Math.max(1, metrics.pxPerSec * Math.max(MIN_MOBILE_ZOOM, metrics.zoom));
}

/** Converts a CSS x coordinate on the strict LTR `+x` timeline axis to integer Flicks. */
export function xToFlicksLtr(xPx: number, metrics: TouchTimelineMetrics): number {
  const pps = effectivePxPerSec(metrics);
  const absX = Math.max(0, xPx + metrics.scrollLeftPx);
  const raw = Math.round((absX / pps) * FLICKS_PER_SECOND);
  return Math.max(0, Math.min(metrics.durationFlicks, raw));
}

/** Converts integer Flicks to a CSS x coordinate relative to the visible LTR viewport. */
export function flicksToXLtr(flicks: number, metrics: TouchTimelineMetrics): number {
  const pps = effectivePxPerSec(metrics);
  return (flicks / FLICKS_PER_SECOND) * pps - metrics.scrollLeftPx;
}

export function deltaPxToFlicks(deltaPx: number, metrics: TouchTimelineMetrics): number {
  return Math.round((deltaPx / effectivePxPerSec(metrics)) * FLICKS_PER_SECOND);
}

export function pointDistance(a: TouchPoint, b: TouchPoint): number {
  return Math.hypot(b.xPx - a.xPx, b.yPx - a.yPx);
}

function findSelectedTrimHit(
  xPx: number,
  laneIndex: number,
  clips: readonly TouchClipBounds[],
  selectedClipId: string,
  metrics: TouchTimelineMetrics,
  halfHit: number,
): TouchHitResult | null {
  const clip = clips.find((c) => c.trackIndex === laneIndex && c.clipId === selectedClipId);
  if (clip === undefined) return null;
  const xStart = flicksToXLtr(clip.startFlicks, metrics);
  const xEnd = flicksToXLtr(clip.startFlicks + clip.durationFlicks, metrics);
  if (Math.abs(xPx - xStart) <= halfHit) return { clipId: clip.clipId, target: "trim-start" };
  if (Math.abs(xPx - xEnd) <= halfHit) return { clipId: clip.clipId, target: "trim-end" };
  return null;
}

function findBodyHit(
  xPx: number,
  laneIndex: number,
  clips: readonly TouchClipBounds[],
  metrics: TouchTimelineMetrics,
): TouchHitResult | null {
  for (const clip of clips) {
    if (clip.trackIndex !== laneIndex) continue;
    const xStart = flicksToXLtr(clip.startFlicks, metrics);
    const xEnd = flicksToXLtr(clip.startFlicks + clip.durationFlicks, metrics);
    if (xPx >= xStart && xPx <= xEnd) return { clipId: clip.clipId, target: "body" };
  }
  return null;
}

/** Hit-tests selected clip `>= 44px` trim handles first so adjacent bodies never shadow them. */
export function hitTestClipAndTrim(
  xPx: number,
  yPx: number,
  clips: readonly TouchClipBounds[],
  selectedClipId: string | null,
  metrics: TouchTimelineMetrics,
): TouchHitResult | null {
  if (yPx < MOBILE_RULER_HEIGHT_PX) return null;
  const laneIndex = Math.floor((yPx - MOBILE_RULER_HEIGHT_PX) / MOBILE_LANE_HEIGHT_PX);
  if (selectedClipId !== null) {
    const handleHit = findSelectedTrimHit(
      xPx,
      laneIndex,
      clips,
      selectedClipId,
      metrics,
      TRIM_HANDLE_HIT_PX / 2,
    );
    if (handleHit !== null) return handleHit;
  }
  return findBodyHit(xPx, laneIndex, clips, metrics);
}

/** Computes clamped pinch zoom while keeping the timeline point under `midpointX` pinned. */
export function computePinchZoom(
  initialZoom: number,
  initialDistPx: number,
  currentDistPx: number,
  midpointX: number,
  metrics: TouchTimelineMetrics,
): { readonly zoom: number; readonly scrollLeftPx: number } {
  const safeInit = Math.max(1, initialDistPx);
  const rawRatio = currentDistPx / safeInit;
  const ratio = Number.isFinite(rawRatio) && rawRatio > 0 ? rawRatio : 1;
  const nextZoom = clampZoom(initialZoom * ratio);
  const anchorFlicks = xToFlicksLtr(midpointX, metrics);
  const nextPps = Math.max(1, metrics.pxPerSec * nextZoom);
  const anchorAbsX = (anchorFlicks / FLICKS_PER_SECOND) * nextPps;
  const totalWidth = (metrics.durationFlicks / FLICKS_PER_SECOND) * nextPps;
  const maxScroll = Math.max(0, totalWidth - metrics.widthPx);
  const nextScroll = Math.max(0, Math.min(maxScroll, Math.round(anchorAbsX - midpointX)));
  return { zoom: nextZoom, scrollLeftPx: nextScroll };
}
