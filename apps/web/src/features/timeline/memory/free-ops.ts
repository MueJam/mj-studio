import { TimelineKernelError } from "../kernel-types";
import { cloneItem, type DraftItem, type DraftModel } from "./draft-types";
import {
  assertTrackCompatibility,
  ensureUniqueItemId,
  findClipLocation,
  insertDraftItem,
  type KernelState,
  mutateState,
  requireTrack,
  requireUnlocked,
  shiftedPayload,
  splitPointPayload,
  trimAnchor,
} from "./kernel-state";

export function moveClipFreeOp(
  state: KernelState,
  clipId: string,
  targetTrackId: string,
  startFlicks: number,
  policyCode: number,
): void {
  mutateState(
    state,
    "move_clip_free",
    (draft) => {
      const source = findClipLocation(draft, clipId);
      if (source.item.kind !== "clip") throw new TimelineKernelError("expected clip");
      if (source.track.kind === "main") throw new TimelineKernelError("Main clips are magnetic");
      const target = requireTrack(draft, targetTrackId);
      if (target.kind === "main") throw new TimelineKernelError("cannot free-move to Main");
      requireUnlocked(source.track);
      requireUnlocked(target);
      const moved: DraftItem = { ...source.item, startFlicks };
      trimAnchor(moved);
      assertTrackCompatibility(target, moved);
      draft.tracks = draft.tracks.map((track) => {
        if (track.trackId === source.track.trackId && track.trackId === targetTrackId) {
          return {
            ...track,
            items: track.items.map((item) => (item.id === clipId ? moved : item)),
          };
        }
        if (track.trackId === source.track.trackId) {
          return { ...track, items: track.items.filter((item) => item.id !== clipId) };
        }
        if (track.trackId === targetTrackId) return { ...track, items: [...track.items, moved] };
        return track;
      });
    },
    policyCode,
  );
}

export function trimClipFreeOp(
  state: KernelState,
  clipId: string,
  startFlicks: number,
  durationFlicks: number,
  sourceInFlicks: number,
  policyCode: number,
): void {
  mutateState(
    state,
    "trim_clip_free",
    (draft) => {
      const location = findClipLocation(draft, clipId);
      if (location.track.kind === "main") throw new TimelineKernelError("use ripple trim on Main");
      requireUnlocked(location.track);
      if (!Number.isFinite(durationFlicks) || durationFlicks < 1) {
        throw new TimelineKernelError("duration must be positive");
      }
      const updated: DraftItem = {
        ...location.item,
        startFlicks: Math.round(startFlicks),
        durationFlicks: Math.round(durationFlicks),
      };
      shiftedPayload(updated, Math.max(0, Math.round(sourceInFlicks)));
      if (updated.startFlicks !== location.item.startFlicks) trimAnchor(updated);
      draft.tracks = draft.tracks.map((track) =>
        track.trackId === location.track.trackId
          ? {
              ...track,
              items: track.items.map((item) => (item.id === clipId ? updated : item)),
            }
          : track,
      );
    },
    policyCode,
  );
}

function buildSplitPair(
  item: DraftItem,
  splitAtFlicks: number,
  rightClipId: string,
): { readonly left: DraftItem; readonly right: DraftItem } {
  const end = item.startFlicks + item.durationFlicks;
  if (splitAtFlicks <= item.startFlicks || splitAtFlicks >= end) {
    throw new TimelineKernelError("split point must lie strictly inside the clip");
  }
  const delta = splitAtFlicks - item.startFlicks;
  const { left, right: rightPayload } = splitPointPayload(item, delta);
  const right: DraftItem = {
    ...rightPayload,
    id: rightClipId,
    startFlicks: splitAtFlicks,
    durationFlicks: end - splitAtFlicks,
  };
  trimAnchor(right);
  left.durationFlicks = delta;
  return { left, right };
}

function timeBasedHandoff(
  item: DraftItem,
  rightId: string,
  right: DraftItem,
  original: {
    readonly durationFlicks: number;
    readonly sourceInFlicks: number;
    readonly speed: number;
  },
  sourcePts: number,
  leftDurationFlicks: number,
): { readonly clipId: string; readonly sourcePtsFlicks: number } | null {
  const origOut = original.sourceInFlicks + Math.round(original.durationFlicks * original.speed);
  const rightIn =
    right.sourceInFlicks ??
    original.sourceInFlicks + Math.round(leftDurationFlicks * original.speed);
  const rightOut = rightIn + Math.round(right.durationFlicks * original.speed);
  if (sourcePts > rightOut && sourcePts <= origOut) {
    return { clipId: rightId, sourcePtsFlicks: rightOut };
  }
  if (sourcePts >= rightIn && sourcePts <= rightOut) {
    const ambiguous = sourcePts === rightIn && rightIn === original.sourceInFlicks;
    if (!ambiguous || item.startFlicks >= right.startFlicks) {
      return { clipId: rightId, sourcePtsFlicks: sourcePts };
    }
  }
  return null;
}

function handoffSplitAnchor(
  item: DraftItem,
  parentId: string,
  rightId: string,
  right: DraftItem,
  original: {
    readonly durationFlicks: number;
    readonly sourceInFlicks: number;
    readonly speed: number;
    readonly timeBased: boolean;
  },
  leftDurationFlicks: number,
): void {
  const anchor = item.anchor;
  if (anchor === undefined || anchor.clipId !== parentId) return;
  const sourcePts = anchor.sourcePtsFlicks;
  if (original.timeBased) {
    const handoff = timeBasedHandoff(item, rightId, right, original, sourcePts, leftDurationFlicks);
    if (handoff !== null) item.anchor = handoff;
    return;
  }
  if (sourcePts >= leftDurationFlicks && sourcePts <= original.durationFlicks) {
    item.anchor = { clipId: rightId, sourcePtsFlicks: sourcePts - leftDurationFlicks };
  }
}

function handoffSplitAnchors(
  draft: DraftModel,
  parentId: string,
  rightId: string,
  right: DraftItem,
  original: {
    readonly durationFlicks: number;
    readonly sourceInFlicks: number;
    readonly speed: number;
    readonly timeBased: boolean;
  },
  leftDurationFlicks: number,
): void {
  for (const track of draft.tracks) {
    for (const item of track.items) {
      if (item.kind !== "clip" || item.id === rightId) continue;
      handoffSplitAnchor(item, parentId, rightId, right, original, leftDurationFlicks);
    }
  }
}

function spliceSplitItems(
  items: readonly DraftItem[],
  clipId: string,
  left: DraftItem,
  right: DraftItem,
): DraftItem[] {
  const next: DraftItem[] = [];
  for (const candidate of items) {
    if (candidate.id === clipId) next.push(left, right);
    else next.push(candidate);
  }
  return next;
}

export function splitClipFreeOp(
  state: KernelState,
  clipId: string,
  splitAtFlicks: number,
  rightClipId: string,
  policyCode: number,
): void {
  mutateState(
    state,
    "split_clip_free",
    (draft) => {
      const location = findClipLocation(draft, clipId);
      if (location.track.kind === "main") throw new TimelineKernelError("use ripple split on Main");
      requireUnlocked(location.track);
      ensureUniqueItemId(draft, rightClipId);
      const originalStart = location.item.startFlicks;
      const original = {
        durationFlicks: location.item.durationFlicks,
        sourceInFlicks: location.item.sourceInFlicks ?? 0,
        speed: location.item.speedMultiplier ?? 1,
        timeBased: location.item.mediaKind === "video" || location.item.mediaKind === "audio",
      };
      const { left, right } = buildSplitPair(location.item, splitAtFlicks, rightClipId);
      draft.tracks = draft.tracks.map((track) =>
        track.trackId === location.track.trackId
          ? { ...track, items: spliceSplitItems(track.items, clipId, left, right) }
          : track,
      );
      handoffSplitAnchors(
        draft,
        clipId,
        rightClipId,
        right,
        original,
        splitAtFlicks - originalStart,
      );
    },
    policyCode,
  );
}

export function removeClipFreeOp(state: KernelState, clipId: string, policyCode: number): void {
  mutateState(
    state,
    "remove_clip_free",
    (draft) => {
      const location = findClipLocation(draft, clipId);
      if (location.track.kind === "main") throw new TimelineKernelError("use lift/ripple on Main");
      requireUnlocked(location.track);
      draft.tracks = draft.tracks.map((track) =>
        track.trackId === location.track.trackId
          ? { ...track, items: track.items.filter((item) => item.id !== clipId) }
          : track,
      );
    },
    policyCode,
  );
}

export function duplicateClipOp(
  state: KernelState,
  clipId: string,
  newClipId: string,
  targetTrackId: string,
  startFlicks: number,
): void {
  mutateState(state, "duplicate_clip", (draft) => {
    const source = findClipLocation(draft, clipId).item;
    if (source.kind !== "clip") throw new TimelineKernelError("expected clip");
    const copy = cloneItem(source);
    copy.id = newClipId;
    copy.startFlicks = startFlicks;
    if (requireTrack(draft, targetTrackId).kind === "main") trimAnchor(copy);
    insertDraftItem(draft, targetTrackId, copy);
  });
}
