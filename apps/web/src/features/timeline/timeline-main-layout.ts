import { rangesOverlap } from "./timeline-overlap";
import type { TimelineItemView, TimelineTrackView } from "./types";

function clipItems(track: TimelineTrackView): TimelineItemView[] {
  return track.items.filter((item) => item.kind === "clip");
}

function safeGapBase(clipId: string): string {
  const clean = clipId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80);
  return `gap-${clean.length > 0 ? clean : "clip"}`;
}

function nextGapId(usedIds: Set<string>, base: string): string {
  let suffix = 1;
  let candidate = `${base}-${suffix}`;
  while (usedIds.has(candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  usedIds.add(candidate);
  return candidate;
}

interface LayoutArgs {
  readonly track: TimelineTrackView;
  readonly clips: readonly TimelineItemView[];
  readonly takenIds: ReadonlySet<string>;
  readonly gapIdBase: string;
}

function reusableGapMap(track: TimelineTrackView): Map<string, TimelineItemView> {
  const gaps = new Map<string, TimelineItemView>();
  for (const item of track.items) {
    if (item.kind !== "gap") continue;
    const key = `${item.startFlicks}:${item.durationFlicks}`;
    if (!gaps.has(key)) gaps.set(key, item);
  }
  return gaps;
}

function reservedItemIds(track: TimelineTrackView, takenIds: ReadonlySet<string>): Set<string> {
  const reserved = new Set(takenIds);
  for (const item of track.items) {
    if (item.kind === "gap") reserved.delete(item.id);
  }
  return reserved;
}

type GapFactory = (startFlicks: number, durationFlicks: number) => TimelineItemView;

function createGapFactory(args: LayoutArgs): GapFactory {
  const reusable = reusableGapMap(args.track);
  const usedIds = reservedItemIds(args.track, args.takenIds);
  const base = safeGapBase(args.gapIdBase);
  return (startFlicks, durationFlicks) => {
    const key = `${startFlicks}:${durationFlicks}`;
    const existing = reusable.get(key);
    if (existing !== undefined && !usedIds.has(existing.id)) {
      usedIds.add(existing.id);
      return existing;
    }
    return {
      id: nextGapId(usedIds, base),
      kind: "gap",
      label: "Gap",
      startFlicks,
      durationFlicks,
    };
  };
}

function sortClipsByStart(clips: readonly TimelineItemView[]): TimelineItemView[] {
  return [...clips].sort((a, b) => a.startFlicks - b.startFlicks || a.id.localeCompare(b.id));
}

function layoutClips(clips: readonly TimelineItemView[], makeGap: GapFactory): TimelineItemView[] {
  const items: TimelineItemView[] = [];
  let cursor = 0;
  for (const clip of clips) {
    if (clip.startFlicks < cursor) return [];
    if (clip.startFlicks > cursor) items.push(makeGap(cursor, clip.startFlicks - cursor));
    items.push(clip);
    cursor = clip.startFlicks + clip.durationFlicks;
  }
  return items;
}

function buildMainTrackLayout(args: LayoutArgs): TimelineItemView[] {
  return layoutClips(sortClipsByStart(args.clips), createGapFactory(args));
}

/** True when `[start, start + duration)` does not overlap any *clip* on the Main track. */
export function canPlaceClipOnMainAt(
  track: TimelineTrackView,
  clipId: string,
  startFlicks: number,
  durationFlicks: number,
): boolean {
  return !clipItems(track).some(
    (item) =>
      item.id !== clipId &&
      rangesOverlap(startFlicks, durationFlicks, item.startFlicks, item.durationFlicks),
  );
}

export interface MainFreeMovePlan {
  readonly startFlicks: number;
  readonly items: TimelineItemView[];
}

/**
 * Plans a free mouse move of a Main-track clip into open space by materializing
 * explicit `Gap` items so the magnetic Main track stays contiguous. Returns `null`
 * when the requested span overlaps another clip (caller falls back to magnetic reorder).
 */
export function planMainFreeMove(args: {
  readonly track: TimelineTrackView;
  readonly clipId: string;
  readonly startFlicks: number;
  readonly takenIds: ReadonlySet<string>;
}): MainFreeMovePlan | null {
  const clip = args.track.items.find((item) => item.id === args.clipId && item.kind === "clip");
  if (clip === undefined) return null;
  const start = Math.max(0, Math.round(args.startFlicks));
  if (!canPlaceClipOnMainAt(args.track, args.clipId, start, clip.durationFlicks)) return null;
  const clips = [
    ...clipItems(args.track).filter((item) => item.id !== args.clipId),
    { ...clip, startFlicks: start },
  ];
  return {
    startFlicks: start,
    items: buildMainTrackLayout({
      track: args.track,
      clips,
      takenIds: args.takenIds,
      gapIdBase: args.clipId,
    }),
  };
}

export interface MainInsertPlan {
  readonly startFlicks: number;
  readonly items: TimelineItemView[];
}

/**
 * Plans inserting a visual clip from an overlay track onto Main. The clip lands at the requested
 * time when that span is free (materializing explicit gaps around it); otherwise slides right to
 * the next free slot. Non-visual payloads (audio/caption) are rejected.
 */
export function planMainInsertClip(args: {
  readonly track: TimelineTrackView;
  readonly clip: TimelineItemView;
  readonly requestedStartFlicks: number;
  readonly takenIds: ReadonlySet<string>;
}): MainInsertPlan | null {
  if (
    args.clip.kind !== "clip" ||
    args.clip.mediaKind === "audio" ||
    args.clip.mediaKind === "caption"
  ) {
    return null;
  }
  const clips = clipItems(args.track).sort(
    (a, b) => a.startFlicks - b.startFlicks || a.id.localeCompare(b.id),
  );
  const duration = Math.max(1, args.clip.durationFlicks);
  let start = Math.max(0, Math.round(args.requestedStartFlicks));
  for (let pass = 0; pass <= clips.length; pass += 1) {
    const hit = clips.find((candidate) =>
      rangesOverlap(start, duration, candidate.startFlicks, candidate.durationFlicks),
    );
    if (hit === undefined) break;
    start = hit.startFlicks + hit.durationFlicks;
  }
  const incoming: TimelineItemView = { ...args.clip, startFlicks: start };
  delete (incoming as { anchor?: unknown }).anchor;
  const items = buildMainTrackLayout({
    track: args.track,
    clips: [...clips, incoming],
    takenIds: args.takenIds,
    gapIdBase: args.clip.id,
  });
  return { startFlicks: start, items };
}

/** Plans Main items after lifting a clip out of Main (preserves gaps before later clips). */
export function planMainRemoveClip(args: {
  readonly track: TimelineTrackView;
  readonly clipId: string;
  readonly takenIds: ReadonlySet<string>;
}): TimelineItemView[] | null {
  const clip = args.track.items.find((item) => item.id === args.clipId && item.kind === "clip");
  if (clip === undefined) return null;
  return buildMainTrackLayout({
    track: args.track,
    clips: clipItems(args.track).filter((item) => item.id !== args.clipId),
    takenIds: args.takenIds,
    gapIdBase: args.clipId,
  });
}
