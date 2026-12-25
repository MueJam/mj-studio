import {
  clipId,
  durationFlicks,
  nonNegativeFlicks,
  type TransactionBuilder,
  trackId,
} from "@muejam/sdk";
import type { MergePlan } from "../timeline/timeline-merge-plan";
import { findNonOverlappingTrackStart } from "../timeline/timeline-overlap";
import { findClipLocation, trackEndFlicks, uniqueTimelineId } from "../timeline/timeline-queries";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "../timeline/types";

export function configureMergeTransaction(
  builder: TransactionBuilder,
  model: TimelineViewModel,
  plan: Extract<MergePlan, { ok: true }>,
): void {
  const earlier =
    plan.kind === "combine"
      ? model.tracks
          .find((track) => track.trackId === plan.trackId)
          ?.items.find((item) => item.id === plan.keptClipId)
      : undefined;
  if (plan.kind === "combine" && earlier !== undefined) {
    builder.trimClip(
      clipId(plan.keptClipId),
      nonNegativeFlicks(earlier.startFlicks),
      durationFlicks(Math.max(1, earlier.durationFlicks)),
      nonNegativeFlicks(earlier.sourceInFlicks ?? 0),
    );
    for (const removedId of plan.removedClipIds) builder.removeClip(clipId(removedId));
    return;
  }
  if (plan.kind === "join") {
    builder.moveClip(
      clipId(plan.movedClipId),
      trackId(plan.trackId),
      nonNegativeFlicks(plan.partnerStartFlicks),
    );
  }
}

export function buildDuplicateClipPlan(
  model: TimelineViewModel,
  clip: string,
): {
  newId: string;
  trackId: string;
  start: number;
  hints: Record<string, { label: string; sourceId?: string; peaks?: readonly number[] }>;
} | null {
  const location = findClipLocation(model, clip);
  if (location === null || location.item.kind !== "clip") return null;
  const newId = uniqueTimelineId(model, clip, "copy");
  const adjacentStart = location.item.startFlicks + location.item.durationFlicks;
  const start =
    location.track.kind === "main"
      ? trackEndFlicks(location.track)
      : location.track.kind === "audio"
        ? adjacentStart
        : findNonOverlappingTrackStart(
            location.track,
            adjacentStart,
            location.item.durationFlicks,
            clip,
          );
  return {
    newId,
    trackId: location.track.trackId,
    start: Math.max(0, Math.round(start)),
    hints: {
      [newId]: {
        label: location.item.label,
        ...(location.item.sourceId !== undefined ? { sourceId: location.item.sourceId } : {}),
        ...(location.item.peaks !== undefined ? { peaks: location.item.peaks } : {}),
      },
    },
  };
}

export function buildLiftGapArgs(track: TimelineTrackView, item: TimelineItemView, gapId: string) {
  return {
    gapId: clipId(gapId),
    trackId: trackId(track.trackId),
    startFlicks: nonNegativeFlicks(Math.max(0, item.startFlicks)),
    durationFlicks: durationFlicks(Math.max(1, item.durationFlicks)),
  };
}
