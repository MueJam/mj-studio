import { clipId, nonNegativeFlicks, type TransactionBuilder, trackId } from "@muejam/sdk";
import type { TimelineKernelPort } from "../timeline/kernel-types";
import {
  planMainFreeMove,
  planMainInsertClip,
  planMainRemoveClip,
} from "../timeline/timeline-main-layout";
import { findNonOverlappingTrackStart } from "../timeline/timeline-overlap";
import { allItemIds, type ClipLocation } from "../timeline/timeline-queries";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";

export interface KernelEditCommand {
  readonly label: string;
  readonly configure: (builder: TransactionBuilder) => void;
  readonly mutate: (port: TimelineKernelPort) => void;
  readonly hints?: Readonly<Record<string, Partial<TimelineItemView>>>;
}

export interface MainMoveContext {
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly executeKernelEdit: (args: KernelEditCommand) => Promise<boolean>;
  readonly reorderMainClip: (
    clip: string,
    mainTrackId: string,
    requestedFlicks: number,
  ) => Promise<boolean>;
}

export function isVisualMainClip(item: TimelineItemView): boolean {
  return (
    item.mediaKind === "video" ||
    item.mediaKind === "image" ||
    item.mediaKind === "vector" ||
    item.mediaKind === undefined
  );
}

export function moveMainClipToOverlay(
  ctx: MainMoveContext,
  clip: string,
  sourceTrackId: string,
  target: TimelineTrackView,
  item: TimelineItemView,
  requestedFlicks: number,
): Promise<boolean> {
  const sourceTrack = ctx.model.tracks.find((track) => track.trackId === sourceTrackId) ?? null;
  if (sourceTrack === null) return Promise.resolve(false);
  const sourceItems = planMainRemoveClip({
    track: sourceTrack,
    clipId: clip,
    takenIds: allItemIds(ctx.model),
  });
  if (sourceItems === null) return Promise.resolve(false);
  // Overlay lanes accept free placement (including overlaps) like a layered phone/desktop NLE.
  const start =
    target.kind === "caption"
      ? findNonOverlappingTrackStart(target, requestedFlicks, item.durationFlicks)
      : Math.max(0, Math.round(requestedFlicks));
  const targetItems = [...target.items, { ...item, startFlicks: start }].sort(
    (a, b) => a.startFlicks - b.startFlicks || a.id.localeCompare(b.id),
  );
  return ctx.executeKernelEdit({
    label: "move_clip_free",
    configure: (builder) =>
      builder.moveClip(clipId(clip), trackId(sourceTrackId), nonNegativeFlicks(start)),
    mutate: (port) =>
      port.replaceTracksBatch(
        [
          { trackId: sourceTrackId, trackKind: "main", items: sourceItems },
          { trackId: target.trackId, trackKind: target.kind, items: targetItems },
        ],
        ctx.binItems,
      ),
  });
}

export function moveMainClipFreely(
  ctx: MainMoveContext,
  clip: string,
  mainTrack: TimelineTrackView,
  requestedFlicks: number,
): Promise<boolean> | null {
  const plan = planMainFreeMove({
    track: mainTrack,
    clipId: clip,
    startFlicks: requestedFlicks,
    takenIds: allItemIds(ctx.model),
  });
  if (plan === null) return null;
  const current = mainTrack.items.find((item) => item.id === clip);
  if (current !== undefined && plan.startFlicks === current.startFlicks) {
    return Promise.resolve(true);
  }
  return ctx.executeKernelEdit({
    label: "move_clip_free",
    configure: (builder) =>
      builder.moveClip(
        clipId(clip),
        trackId(mainTrack.trackId),
        nonNegativeFlicks(plan.startFlicks),
      ),
    mutate: (port) =>
      port.replaceTracksBatch(
        [{ trackId: mainTrack.trackId, trackKind: "main", items: plan.items }],
        ctx.binItems,
      ),
  });
}

export function moveMainClipAction(
  ctx: MainMoveContext,
  clip: string,
  location: ClipLocation,
  target: TimelineTrackView,
  requested: number,
  rejectWithNotice: (message: string) => false,
): Promise<boolean> {
  if (target.kind === "overlay" && target.locked !== true && isVisualMainClip(location.item)) {
    return moveMainClipToOverlay(
      ctx,
      clip,
      location.track.trackId,
      target,
      location.item,
      requested,
    );
  }
  if (target.kind !== "main" || target.trackId !== location.track.trackId) {
    return Promise.resolve(
      rejectWithNotice("Video 1 clips can only move to Video 2+ tracks or reorder."),
    );
  }
  const freeMove = moveMainClipFreely(ctx, clip, location.track, requested);
  if (freeMove !== null) return freeMove;
  return ctx.reorderMainClip(clip, location.track.trackId, requested);
}

export function moveOverlayClip(
  ctx: MainMoveContext,
  clip: string,
  target: TimelineTrackView,
  durationFlicks: number,
  requested: number,
): Promise<boolean> {
  const start =
    target.kind === "caption"
      ? findNonOverlappingTrackStart(target, requested, durationFlicks, clip)
      : Math.max(0, Math.round(requested));
  return ctx.executeKernelEdit({
    label: "move_clip_free",
    configure: (builder) =>
      builder.moveClip(clipId(clip), trackId(target.trackId), nonNegativeFlicks(start)),
    mutate: (port) => port.moveClipFree(clip, target.trackId, start, 0),
  });
}

/** Moves an overlay video/image clip onto Main, preserving gaps and sliding past occupied spans. */
export function moveOverlayClipToMain(
  ctx: MainMoveContext,
  clip: string,
  sourceTrack: TimelineTrackView,
  targetMain: TimelineTrackView,
  item: TimelineItemView,
  requestedFlicks: number,
): Promise<boolean> {
  const plan = planMainInsertClip({
    track: targetMain,
    clip: item,
    requestedStartFlicks: requestedFlicks,
    takenIds: allItemIds(ctx.model),
  });
  if (plan === null) return Promise.resolve(false);
  const sourceItems = sourceTrack.items.filter((candidate) => candidate.id !== clip);
  return ctx.executeKernelEdit({
    label: "move_clip_free",
    configure: (builder) =>
      builder.moveClip(
        clipId(clip),
        trackId(targetMain.trackId),
        nonNegativeFlicks(plan.startFlicks),
      ),
    mutate: (port) =>
      port.replaceTracksBatch(
        [
          { trackId: sourceTrack.trackId, trackKind: sourceTrack.kind, items: sourceItems },
          { trackId: targetMain.trackId, trackKind: "main", items: plan.items },
        ],
        ctx.binItems,
      ),
  });
}
