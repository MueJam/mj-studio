import { findClipLocation } from "./timeline-queries";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "./types";

export interface MergePlanSuccess {
  readonly ok: true;
  readonly kind: "combine" | "join";
  readonly trackId: string;
  readonly trackKind: TimelineTrackView["kind"];
  readonly items: TimelineItemView[];
  readonly keptClipId: string;
  readonly movedClipId: string;
  readonly removedClipIds: readonly string[];
  readonly removedGapIds: readonly string[];
  readonly partnerStartFlicks: number;
  readonly hint: Partial<TimelineItemView>;
  readonly message: string;
}

export interface MergePlanFailure {
  readonly ok: false;
  readonly message: string;
}

export type MergePlan = MergePlanSuccess | MergePlanFailure;

interface MergePair {
  readonly earlier: TimelineItemView;
  readonly later: TimelineItemView;
}

function fail(message: string): MergePlanFailure {
  return { ok: false, message };
}

function byStart(a: TimelineItemView, b: TimelineItemView): number {
  return a.startFlicks - b.startFlicks || a.id.localeCompare(b.id);
}

function packMainContiguous(items: readonly TimelineItemView[]): TimelineItemView[] {
  let cursor = 0;
  return [...items].sort(byStart).map((item) => {
    const packed = { ...item, startFlicks: cursor };
    cursor += item.durationFlicks;
    return packed;
  });
}

function sameSourceIdentity(earlier: TimelineItemView, later: TimelineItemView): boolean {
  const hasAsset = earlier.assetId !== undefined || later.assetId !== undefined;
  const hasSource = earlier.sourceId !== undefined || later.sourceId !== undefined;
  if (hasAsset) return earlier.assetId !== undefined && earlier.assetId === later.assetId;
  if (hasSource) return earlier.sourceId !== undefined && earlier.sourceId === later.sourceId;
  return sameBinaryPeaks(earlier.peaks, later.peaks);
}

function sameBinaryPeaks(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
): boolean {
  if (a === undefined || b === undefined || a.length === 0 || a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

function timeSourceContinuous(earlier: TimelineItemView, later: TimelineItemView): boolean {
  if (earlier.mediaKind !== "video" && earlier.mediaKind !== "audio") return false;
  const speed = earlier.speedMultiplier ?? 1;
  if ((later.speedMultiplier ?? 1) !== speed) return false;
  const expectedIn = (earlier.sourceInFlicks ?? 0) + Math.round(earlier.durationFlicks * speed);
  return Math.abs((later.sourceInFlicks ?? 0) - expectedIn) <= 1;
}

function canCombine(earlier: TimelineItemView, later: TimelineItemView): boolean {
  if (earlier.kind !== "clip" || later.kind !== "clip") return false;
  if (earlier.mediaKind !== later.mediaKind) return false;
  if (later.startFlicks !== earlier.startFlicks + earlier.durationFlicks) return false;
  if (!sameSourceIdentity(earlier, later)) return false;
  return earlier.mediaKind === "image" || timeSourceContinuous(earlier, later);
}

function combinePeaks(
  earlier: TimelineItemView,
  later: TimelineItemView,
): TimelineItemView["peaks"] {
  const a = earlier.peaks;
  const b = later.peaks;
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (sameBinaryPeaks(a, b)) return a;
  return [...a, ...b];
}

function buildCombined(
  track: TimelineTrackView,
  earlier: TimelineItemView,
  later: TimelineItemView,
  removedGapIds: ReadonlySet<string>,
): { readonly items: TimelineItemView[]; readonly merged: TimelineItemView } {
  const peaks = combinePeaks(earlier, later);
  const merged: TimelineItemView = {
    ...earlier,
    durationFlicks: earlier.durationFlicks + later.durationFlicks,
    ...(peaks !== undefined ? { peaks } : {}),
  };
  const without = track.items
    .filter((item) => item.id !== later.id && !removedGapIds.has(item.id))
    .map((item) => (item.id === earlier.id ? merged : item));
  return {
    items: track.kind === "main" ? packMainContiguous(without) : without.sort(byStart),
    merged,
  };
}

function buildJoined(
  track: TimelineTrackView,
  pair: MergePair,
  removedGapIds: ReadonlySet<string>,
): TimelineItemView[] {
  const deltaFlicks =
    pair.earlier.startFlicks + pair.earlier.durationFlicks - pair.later.startFlicks;
  const withoutGaps = track.items.filter((item) => !removedGapIds.has(item.id));
  if (track.kind === "main") return packMainContiguous(withoutGaps);
  return withoutGaps
    .map((item) =>
      item.startFlicks >= pair.later.startFlicks
        ? { ...item, startFlicks: item.startFlicks + deltaFlicks }
        : item,
    )
    .sort(byStart);
}

function resolvePair(
  track: TimelineTrackView,
  selected: TimelineItemView,
  clipId: string,
): MergePair | null {
  const clips = track.items.filter((item) => item.kind === "clip").sort(byStart);
  const index = clips.findIndex((item) => item.id === clipId);
  const partner = clips[index + 1] ?? clips[index - 1];
  if (index < 0 || partner === undefined) return null;
  return partner.startFlicks < selected.startFlicks
    ? { earlier: partner, later: selected }
    : { earlier: selected, later: partner };
}

function gapIdsBetween(track: TimelineTrackView, pair: MergePair): Set<string> {
  return new Set(
    track.items
      .filter(
        (item) =>
          item.kind === "gap" &&
          item.startFlicks >= pair.earlier.startFlicks &&
          item.startFlicks < pair.later.startFlicks,
      )
      .map((item) => item.id),
  );
}

function combinePlan(
  track: TimelineTrackView,
  pair: MergePair,
  removedGapIds: ReadonlySet<string>,
): MergePlanSuccess {
  const { items, merged } = buildCombined(track, pair.earlier, pair.later, removedGapIds);
  return {
    ok: true,
    kind: "combine",
    trackId: track.trackId,
    trackKind: track.kind,
    items,
    keptClipId: pair.earlier.id,
    movedClipId: pair.later.id,
    removedClipIds: [pair.later.id],
    removedGapIds: [...removedGapIds],
    partnerStartFlicks: pair.earlier.startFlicks,
    hint: {
      label: merged.label,
      ...(merged.sourceId !== undefined ? { sourceId: merged.sourceId } : {}),
      ...(merged.peaks !== undefined ? { peaks: merged.peaks } : {}),
    },
    message: "Merged clips into one.",
  };
}

function joinPlanOrFail(
  track: TimelineTrackView,
  pair: MergePair,
  removedGapIds: ReadonlySet<string>,
): MergePlan {
  const gapFlicks =
    pair.later.startFlicks - (pair.earlier.startFlicks + pair.earlier.durationFlicks);
  if (gapFlicks === 0) {
    return fail("These clips already touch. Only continuous clips from the same source combine.");
  }
  const items = buildJoined(track, pair, removedGapIds);
  const shiftedLater = items.find((item) => item.id === pair.later.id);
  return {
    ok: true,
    kind: "join",
    trackId: track.trackId,
    trackKind: track.kind,
    items,
    keptClipId: pair.earlier.id,
    movedClipId: pair.later.id,
    removedClipIds: [],
    removedGapIds: [...removedGapIds],
    partnerStartFlicks:
      shiftedLater?.startFlicks ?? pair.earlier.startFlicks + pair.earlier.durationFlicks,
    hint: {},
    message: gapFlicks > 0 ? "Joined clips and closed the gap." : "Joined overlapping clips.",
  };
}

/**
 * Merges the selected clip with its nearest same-track neighbor (next, or previous if last):
 * continuous same-source clips combine into one clip; other pairs join by closing their space.
 */
export function planMergeWithNeighbor(model: TimelineViewModel, clipId: string): MergePlan {
  const location = findClipLocation(model, clipId);
  if (location === null || location.item.kind !== "clip") {
    return fail("Select a clip on the timeline to merge.");
  }
  if (location.track.locked === true) return fail("Unlock this track before merging clips.");
  const pair = resolvePair(location.track, location.item, clipId);
  if (pair === null) return fail("Add another clip on this track to merge with.");
  const removedGapIds = gapIdsBetween(location.track, pair);
  return canCombine(pair.earlier, pair.later)
    ? combinePlan(location.track, pair, removedGapIds)
    : joinPlanOrFail(location.track, pair, removedGapIds);
}
