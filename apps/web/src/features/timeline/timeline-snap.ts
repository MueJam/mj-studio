import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { TimelineBookmark, TimelineViewModel } from "./types";

export const DEFAULT_SNAP_THRESHOLD_PX = 8;

export interface SnapResult {
  readonly flicks: number;
  readonly guideFlicks: number | null;
}

function addTrackTargets(
  track: TimelineViewModel["tracks"][number],
  excluded: ReadonlySet<string>,
  targets: Set<number>,
): void {
  if (track.hidden === true) return;
  for (const item of track.items) {
    if (excluded.has(item.id)) continue;
    targets.add(item.startFlicks);
    targets.add(item.startFlicks + item.durationFlicks);
  }
}

export function collectSnapTargets(args: {
  readonly model: TimelineViewModel;
  readonly playheadFlicks?: number;
  readonly bookmarks?: readonly TimelineBookmark[];
  readonly excludeClipIds?: readonly string[];
}): number[] {
  const excluded = new Set(args.excludeClipIds ?? []);
  const targets = new Set<number>([0]);
  for (const track of args.model.tracks) addTrackTargets(track, excluded, targets);
  if (args.playheadFlicks !== undefined) targets.add(Math.round(args.playheadFlicks));
  for (const bookmark of args.bookmarks ?? []) targets.add(bookmark.flicks);
  return [...targets].filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
}

function thresholdFlicks(zoomPxPerSec: number, thresholdPx: number): number {
  const safeZoom = Math.max(1, zoomPxPerSec);
  return (thresholdPx / safeZoom) * FLICKS_PER_SECOND;
}

export function snapEdgeToTargets(
  rawFlicks: number,
  targets: readonly number[],
  zoomPxPerSec: number,
  thresholdPx = DEFAULT_SNAP_THRESHOLD_PX,
): SnapResult {
  const tolerance = thresholdFlicks(zoomPxPerSec, thresholdPx);
  let bestTarget: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const target of targets) {
    const distance = Math.abs(target - rawFlicks);
    if (distance <= tolerance && distance < bestDistance) {
      bestDistance = distance;
      bestTarget = target;
    }
  }
  if (bestTarget === null) {
    return { flicks: Math.max(0, Math.round(rawFlicks)), guideFlicks: null };
  }
  return { flicks: Math.max(0, Math.round(bestTarget)), guideFlicks: bestTarget };
}

export function snapMoveStart(
  rawStartFlicks: number,
  durationFlicks: number,
  targets: readonly number[],
  zoomPxPerSec: number,
  thresholdPx = DEFAULT_SNAP_THRESHOLD_PX,
): SnapResult {
  const tolerance = thresholdFlicks(zoomPxPerSec, thresholdPx);
  let bestDelta = 0;
  let bestGuide: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const target of targets) {
    const startDelta = target - rawStartFlicks;
    if (Math.abs(startDelta) <= tolerance && Math.abs(startDelta) < bestDistance) {
      bestDistance = Math.abs(startDelta);
      bestDelta = startDelta;
      bestGuide = target;
    }
    const endTarget = target - durationFlicks;
    const endDelta = endTarget - rawStartFlicks;
    if (Math.abs(endDelta) <= tolerance && Math.abs(endDelta) < bestDistance) {
      bestDistance = Math.abs(endDelta);
      bestDelta = endDelta;
      bestGuide = target;
    }
  }
  const snapped = Math.max(0, Math.round(rawStartFlicks + bestDelta));
  return { flicks: snapped, guideFlicks: bestGuide };
}
