import type { TrackKind } from "@muejam/sdk";
import { frameFlicks, trackAtY } from "./timeline-geometry";
import { canPlaceClipOnMainAt } from "./timeline-main-layout";
import { collectSnapTargets, snapEdgeToTargets, snapMoveStart } from "./timeline-snap";
import type {
  TimelineDragPreview,
  TimelineInteractionCallbacks,
  TimelineMediaKind,
  TimelineRenderOptions,
  TimelineTrackView,
  TimelineViewModel,
} from "./types";

export interface DragState {
  readonly kind: "move" | "trim-left" | "trim-right";
  readonly clipId: string;
  readonly mediaKind: TimelineMediaKind | undefined;
  readonly sourceTrackId: string;
  readonly sourceTrackKind: TrackKind;
  readonly originalStart: number;
  readonly originalDuration: number;
  readonly originalSourceIn: number;
  readonly offsetFlicks: number;
  readonly speed: number;
  targetTrackId: string;
  previewStart: number;
  previewDuration: number;
  previewSourceIn: number;
}

export interface DragPreviewResult {
  readonly preview: TimelineDragPreview;
  readonly guideFlicks: number | null;
}

export interface DragComputeContext {
  readonly model: TimelineViewModel;
  readonly zoomPxPerSec: number;
  readonly scrollLeftPx: number;
  readonly snapEnabled: boolean;
  readonly targets: readonly number[];
  readonly x: number;
  readonly y: number;
  readonly flicksAtPointer: number;
}

type DragTrackInfo = Pick<DragState, "sourceTrackId" | "sourceTrackKind" | "mediaKind">;

function isVisualDrag(drag: DragTrackInfo): boolean {
  if (drag.mediaKind === "video" || drag.mediaKind === "image" || drag.mediaKind === "vector") {
    return true;
  }
  return (
    drag.mediaKind === undefined &&
    drag.sourceTrackKind !== "audio" &&
    drag.sourceTrackKind !== "caption"
  );
}

function matchesLaneKind(drag: DragTrackInfo, trackKind: TrackKind): boolean {
  if (drag.mediaKind === "generator") return trackKind === drag.sourceTrackKind;
  if (trackKind === "main") return isVisualDrag(drag);
  if (trackKind === "overlay") return isVisualDrag(drag);
  if (trackKind === "audio") {
    return (
      drag.mediaKind === "audio" ||
      (drag.mediaKind === undefined && drag.sourceTrackKind === "audio")
    );
  }
  return (
    drag.mediaKind === "caption" ||
    (drag.mediaKind === undefined && drag.sourceTrackKind === "caption")
  );
}

export function canDropClipOnTrack(drag: DragTrackInfo, track: TimelineTrackView): boolean {
  if (track.trackId === drag.sourceTrackId) return true;
  if (track.locked === true || track.hidden === true) return false;
  return matchesLaneKind(drag, track.kind);
}

function quantize(flicks: number, model: TimelineViewModel): number {
  const step = frameFlicks(model.fpsNum, model.fpsDen);
  return Math.round(flicks / step) * step;
}

export function mainReorderPreviewStart(args: {
  readonly model: TimelineViewModel;
  readonly trackId: string;
  readonly clipId: string;
  readonly desiredStartFlicks: number;
}): number {
  const track = args.model.tracks.find((candidate) => candidate.trackId === args.trackId);
  if (track === undefined) return Math.max(0, args.desiredStartFlicks);
  const others = track.items
    .filter((item) => item.id !== args.clipId)
    .sort((a, b) => a.startFlicks - b.startFlicks || a.id.localeCompare(b.id));
  let bestStart = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  let cursor = 0;
  for (let index = 0; index <= others.length; index += 1) {
    const distance = Math.abs(cursor - args.desiredStartFlicks);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestStart = cursor;
    }
    const item = others[index];
    if (item !== undefined) cursor += item.durationFlicks;
  }
  return bestStart;
}

function mainStayPreview(drag: DragState, ctx: DragComputeContext): DragPreviewResult {
  const sourceTrack = ctx.model.tracks.find((track) => track.trackId === drag.sourceTrackId);
  const rawStart = Math.max(0, quantize(ctx.flicksAtPointer - drag.offsetFlicks, ctx.model));
  const snapped = ctx.snapEnabled
    ? snapMoveStart(rawStart, drag.originalDuration, ctx.targets, ctx.zoomPxPerSec)
    : { flicks: rawStart, guideFlicks: null };
  if (
    sourceTrack !== undefined &&
    canPlaceClipOnMainAt(sourceTrack, drag.clipId, snapped.flicks, drag.originalDuration)
  ) {
    drag.targetTrackId = drag.sourceTrackId;
    drag.previewStart = snapped.flicks;
    drag.previewDuration = drag.originalDuration;
    return {
      preview: {
        kind: "move",
        clipId: drag.clipId,
        trackId: drag.sourceTrackId,
        startFlicks: drag.previewStart,
        durationFlicks: drag.previewDuration,
      },
      guideFlicks: snapped.guideFlicks,
    };
  }
  drag.targetTrackId = drag.sourceTrackId;
  drag.previewStart = mainReorderPreviewStart({
    model: ctx.model,
    trackId: drag.sourceTrackId,
    clipId: drag.clipId,
    desiredStartFlicks: rawStart,
  });
  drag.previewDuration = drag.originalDuration;
  return {
    preview: {
      kind: "move",
      clipId: drag.clipId,
      trackId: drag.sourceTrackId,
      startFlicks: drag.previewStart,
      durationFlicks: drag.previewDuration,
    },
    guideFlicks: null,
  };
}

export function computeMovePreview(drag: DragState, ctx: DragComputeContext): DragPreviewResult {
  const trackHit = trackAtY(ctx.model.tracks, ctx.y);
  const canMoveToHit =
    trackHit !== null &&
    trackHit.track.trackId !== drag.sourceTrackId &&
    canDropClipOnTrack(drag, trackHit.track);
  if (drag.sourceTrackKind === "main" && !canMoveToHit) {
    return mainStayPreview(drag, ctx);
  }
  const rawStart = Math.max(0, quantize(ctx.flicksAtPointer - drag.offsetFlicks, ctx.model));
  const snapped = ctx.snapEnabled
    ? snapMoveStart(rawStart, drag.originalDuration, ctx.targets, ctx.zoomPxPerSec)
    : { flicks: rawStart, guideFlicks: null };
  drag.previewStart = snapped.flicks;
  drag.previewDuration = drag.originalDuration;
  drag.targetTrackId =
    trackHit !== null && canDropClipOnTrack(drag, trackHit.track)
      ? trackHit.track.trackId
      : drag.sourceTrackId;
  return {
    preview: {
      kind: "move",
      clipId: drag.clipId,
      trackId: drag.targetTrackId,
      startFlicks: drag.previewStart,
      durationFlicks: drag.previewDuration,
    },
    guideFlicks: snapped.guideFlicks,
  };
}

export function computeTrimPreview(
  drag: DragState,
  ctx: DragComputeContext,
  kind: "trim-left" | "trim-right",
): DragPreviewResult {
  const step = frameFlicks(ctx.model.fpsNum, ctx.model.fpsDen);
  const end = drag.originalStart + drag.originalDuration;
  const rawEdge = Math.max(0, quantize(ctx.flicksAtPointer, ctx.model));
  const snapped = ctx.snapEnabled
    ? snapEdgeToTargets(rawEdge, ctx.targets, ctx.zoomPxPerSec)
    : { flicks: rawEdge, guideFlicks: null };
  if (kind === "trim-left") {
    const newStart = Math.min(Math.max(0, snapped.flicks), end - step);
    const delta = newStart - drag.originalStart;
    drag.previewStart = newStart;
    drag.previewDuration = end - newStart;
    drag.previewSourceIn = Math.max(0, Math.round(drag.originalSourceIn + delta * drag.speed));
  } else {
    const newEnd = Math.max(drag.originalStart + step, snapped.flicks);
    drag.previewStart = drag.originalStart;
    drag.previewDuration = newEnd - drag.originalStart;
    drag.previewSourceIn = drag.originalSourceIn;
  }
  return {
    preview: {
      kind,
      clipId: drag.clipId,
      trackId: drag.sourceTrackId,
      startFlicks: drag.previewStart,
      durationFlicks: drag.previewDuration,
    },
    guideFlicks: snapped.guideFlicks,
  };
}

export function quantizeScrubFlicks(
  flicks: number,
  model: TimelineViewModel,
  durationFlicks: number,
): number {
  const clamped = Math.min(Math.max(0, flicks), Math.max(0, durationFlicks));
  const step = frameFlicks(model.fpsNum, model.fpsDen);
  return Math.min(Math.max(0, Math.round(clamped / step) * step), Math.max(0, durationFlicks));
}

export function isScrubTarget(
  y: number,
  x: number,
  playheadX: number,
  rulerHeightPx: number,
): boolean {
  return y < rulerHeightPx || Math.abs(x - playheadX) <= 6;
}

export function snapEnabledFromOptions(options: TimelineRenderOptions): boolean {
  return options.snapEnabled !== false;
}

export function buildDragContext(args: {
  readonly model: TimelineViewModel;
  readonly options: TimelineRenderOptions;
  readonly playheadFlicks: number;
  readonly scrollLeftPx: number;
  readonly drag: Pick<DragState, "clipId">;
  readonly x: number;
  readonly y: number;
  readonly flicksAtPointer: number;
}): DragComputeContext {
  const snapEnabled = snapEnabledFromOptions(args.options);
  return {
    model: args.model,
    zoomPxPerSec: args.options.zoomPxPerSec,
    scrollLeftPx: args.scrollLeftPx,
    snapEnabled,
    targets: snapEnabled
      ? collectSnapTargets({
          model: args.model,
          playheadFlicks: args.playheadFlicks,
          bookmarks: args.options.bookmarks,
          excludeClipIds: [args.drag.clipId],
        })
      : [],
    x: args.x,
    y: args.y,
    flicksAtPointer: args.flicksAtPointer,
  };
}

export function commitDragCallbacks(
  drag: DragState,
  callbacks: TimelineInteractionCallbacks,
): void {
  if (drag.kind === "move") {
    if (drag.targetTrackId !== drag.sourceTrackId || drag.previewStart !== drag.originalStart) {
      callbacks.onMoveClip(drag.clipId, drag.targetTrackId, drag.previewStart);
    }
    return;
  }
  const changed =
    drag.previewStart !== drag.originalStart ||
    drag.previewDuration !== drag.originalDuration ||
    drag.previewSourceIn !== drag.originalSourceIn;
  if (changed) {
    callbacks.onTrimClip(
      drag.clipId,
      drag.kind === "trim-left" ? "left" : "right",
      drag.previewStart,
      drag.previewDuration,
      drag.previewSourceIn,
    );
  }
}
