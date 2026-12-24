import { FLICKS_PER_SECOND, type TrackKind } from "@muejam/sdk";
import { flicksToCanvasX } from "./time-format";
import {
  TIMELINE_RULER_HEIGHT_PX,
  type TimelineItemView,
  type TimelineTrackView,
  type TimelineViewModel,
} from "./types";

export { TIMELINE_RULER_HEIGHT_PX };

export const TIMELINE_TRACK_HEIGHTS_PX: Readonly<Record<TrackKind, number>> = {
  main: 48,
  overlay: 36,
  audio: 32,
  caption: 28,
};

export const TIMELINE_TRACK_HEADER_CLASSES: Readonly<Record<TrackKind, string>> = {
  main: "studio-tl-header studio-tl-header--main",
  overlay: "studio-tl-header studio-tl-header--overlay",
  audio: "studio-tl-header studio-tl-header--audio",
  caption: "studio-tl-header studio-tl-header--caption",
};

export const TIMELINE_TRIM_HANDLE_PX = 6;
export const TIMELINE_MIN_CLIP_WIDTH_PX = 12;

export function trackHeightPx(kind: TrackKind): number {
  return TIMELINE_TRACK_HEIGHTS_PX[kind];
}

export function trackHeaderClass(kind: TrackKind): string {
  return TIMELINE_TRACK_HEADER_CLASSES[kind];
}

export function totalTracksHeightPx(tracks: readonly TimelineTrackView[]): number {
  return tracks.reduce((sum, track) => sum + trackHeightPx(track.kind), 0);
}

export function timelineCanvasHeightPx(tracks: readonly TimelineTrackView[]): number {
  return TIMELINE_RULER_HEIGHT_PX + totalTracksHeightPx(tracks);
}

export interface TimelineTrackHit {
  readonly track: TimelineTrackView;
  readonly index: number;
  readonly topY: number;
  readonly heightPx: number;
}

export function trackAtY(tracks: readonly TimelineTrackView[], y: number): TimelineTrackHit | null {
  let top = TIMELINE_RULER_HEIGHT_PX;
  for (let index = 0; index < tracks.length; index += 1) {
    const track = tracks[index];
    if (track === undefined) continue;
    const heightPx = trackHeightPx(track.kind);
    if (y >= top && y < top + heightPx) {
      return { track, index, topY: top, heightPx };
    }
    top += heightPx;
  }
  return null;
}

export interface TimelineClipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function clipRectPx(
  item: TimelineItemView,
  topY: number,
  heightPx: number,
  zoomPxPerSec: number,
  scrollLeftPx: number,
): TimelineClipRect {
  const x0 = flicksToCanvasX(item.startFlicks, zoomPxPerSec, scrollLeftPx);
  const x1 = flicksToCanvasX(item.startFlicks + item.durationFlicks, zoomPxPerSec, scrollLeftPx);
  return {
    x: x0,
    y: topY + 4,
    width: Math.max(2, x1 - x0),
    height: Math.max(4, heightPx - 8),
  };
}

export type ClipEdge = "left" | "right" | null;

function resolveClipEdge(
  item: TimelineItemView,
  rect: TimelineClipRect,
  x: number,
  handlePx: number,
): ClipEdge {
  if (item.kind !== "clip" || rect.width < handlePx * 3) return null;
  if (x - rect.x <= handlePx) return "left";
  if (rect.x + rect.width - x <= handlePx) return "right";
  return null;
}

export interface TimelineClipHit {
  readonly track: TimelineTrackView;
  readonly trackIndex: number;
  readonly item: TimelineItemView;
  readonly rect: TimelineClipRect;
  readonly edge: ClipEdge;
}

function hitClipInLane(args: {
  readonly track: TimelineTrackView;
  readonly trackIndex: number;
  readonly topY: number;
  readonly heightPx: number;
  readonly x: number;
  readonly y: number;
  readonly zoomPxPerSec: number;
  readonly scrollLeftPx: number;
  readonly handlePx: number;
}): TimelineClipHit | null {
  let fallback: TimelineClipHit | null = null;
  for (const item of args.track.items) {
    const rect = clipRectPx(item, args.topY, args.heightPx, args.zoomPxPerSec, args.scrollLeftPx);
    const insideY = args.y >= rect.y && args.y <= rect.y + rect.height;
    const insideX = args.x >= rect.x && args.x <= rect.x + rect.width;
    if (!insideY || !insideX) continue;
    const edge = resolveClipEdge(item, rect, args.x, args.handlePx);
    const hit: TimelineClipHit = {
      track: args.track,
      trackIndex: args.trackIndex,
      item,
      rect,
      edge,
    };
    if (edge !== null) return hit;
    fallback = hit;
  }
  return fallback;
}

export function hitTestClip(args: {
  readonly model: TimelineViewModel;
  readonly x: number;
  readonly y: number;
  readonly zoomPxPerSec: number;
  readonly scrollLeftPx: number;
  readonly trimHandlePx?: number;
}): TimelineClipHit | null {
  const trackHit = trackAtY(args.model.tracks, args.y);
  if (trackHit === null || trackHit.track.hidden === true) return null;
  return hitClipInLane({
    track: trackHit.track,
    trackIndex: trackHit.index,
    topY: trackHit.topY,
    heightPx: trackHit.heightPx,
    x: args.x,
    y: args.y,
    zoomPxPerSec: args.zoomPxPerSec,
    scrollLeftPx: args.scrollLeftPx,
    handlePx: args.trimHandlePx ?? TIMELINE_TRIM_HANDLE_PX,
  });
}

export interface TimelineFrameQuantizer {
  readonly fpsNum: number;
  readonly fpsDen: number;
}

export function frameFlicks(fpsNum: number, fpsDen: number): number {
  return Math.max(1, Math.round((FLICKS_PER_SECOND * Math.max(1, fpsDen)) / Math.max(1, fpsNum)));
}

export function quantizeFlicks(flicks: number, fpsNum: number, fpsDen: number): number {
  const step = frameFlicks(fpsNum, fpsDen);
  return Math.round(flicks / step) * step;
}

export function clampStartFlicks(flicks: number): number {
  if (!Number.isFinite(flicks)) return 0;
  return Math.max(0, Math.round(flicks));
}
