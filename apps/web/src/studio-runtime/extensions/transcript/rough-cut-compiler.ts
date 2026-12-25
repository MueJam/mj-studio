import { MAX_SILENCE_PADDING_MS, MIN_SILENCE_PADDING_MS } from "@muejam/sdk";
import type { ReplaceTrackUpdate } from "../../timeline/kernel-types";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "../../timeline/types";
import {
  collectModelIds,
  frameStepFlicks,
  MS_FLICKS,
  makeUniqueSliceId,
  mergeSourceRanges,
  type SourceRange,
  sourceToTimelineOffset,
  subtractSourceRanges,
  timelineToSourceOffset,
} from "./source-ranges";
import type { ProjectedTranscriptWord, TranscriptDocumentData } from "./types";

export type { SourceRange } from "./source-ranges";
export {
  frameStepFlicks,
  mergeSourceRanges,
  sourceToTimelineOffset,
  subtractSourceRanges,
  timelineToSourceOffset,
} from "./source-ranges";

export interface SliceMapping {
  readonly origClipId: string;
  readonly newClip: TimelineItemView;
  readonly sourceStartFlicks: number;
  readonly sourceEndFlicks: number;
}

export type RoughCutResult =
  | {
      readonly ok: true;
      readonly updates: readonly ReplaceTrackUpdate[];
      readonly excisedCount: number;
      readonly keptDurationFlicks: number;
      readonly hints: Readonly<Record<string, Partial<TimelineItemView>>>;
    }
  | { readonly ok: false; readonly message: string };

function projectClipWords(
  trackId: string,
  clip: TimelineItemView,
  words: TranscriptDocumentData["words"],
): ProjectedTranscriptWord[] {
  const speed = clip.speedMultiplier ?? 1;
  const srcIn = clip.sourceInFlicks ?? 0;
  const srcOut = srcIn + timelineToSourceOffset(clip.durationFlicks, speed);
  const out: ProjectedTranscriptWord[] = [];
  for (const word of words) {
    if (word.endFlicks <= srcIn || word.startFlicks >= srcOut) continue;
    const cStart = Math.max(srcIn, word.startFlicks);
    const cEnd = Math.min(srcOut, word.endFlicks);
    out.push({
      word,
      clipId: clip.id,
      trackId,
      timelineStartFlicks: clip.startFlicks + sourceToTimelineOffset(cStart - srcIn, speed),
      timelineEndFlicks: clip.startFlicks + sourceToTimelineOffset(cEnd - srcIn, speed),
    });
  }
  return out;
}

/** Projects immutable source-PTS words onto live timeline clips (bijective across edits & undo). */
export function projectWordsOntoTimeline(
  model: TimelineViewModel,
  transcript: TranscriptDocumentData,
): readonly ProjectedTranscriptWord[] {
  const main = model.tracks.find((t) => t.kind === "main");
  if (main === undefined) return [];
  const out: ProjectedTranscriptWord[] = [];
  for (const clip of main.items) {
    if (clip.kind !== "clip" || clip.assetId !== transcript.assetSha256) continue;
    out.push(...projectClipWords(main.trackId, clip, transcript.words));
  }
  return out.sort((a, b) => a.timelineStartFlicks - b.timelineStartFlicks);
}

function rebindAnchorItem(
  item: TimelineItemView,
  affectedClipIds: ReadonlySet<string>,
  slices: readonly SliceMapping[],
): { readonly item: TimelineItemView; readonly changed: boolean } {
  const anchor = item.anchor;
  if (item.kind !== "clip" || anchor === undefined || !affectedClipIds.has(anchor.clipId)) {
    return { item, changed: false };
  }
  const sPts = anchor.sourcePtsFlicks;
  const hit = slices.find(
    (s) =>
      (s.origClipId === anchor.clipId || affectedClipIds.has(s.origClipId)) &&
      sPts >= s.sourceStartFlicks &&
      sPts < s.sourceEndFlicks,
  );
  if (hit === undefined) {
    const { anchor: _removed, ...detached } = item;
    return { item: detached, changed: true };
  }
  const speed = hit.newClip.speedMultiplier ?? 1;
  return {
    changed: true,
    item: {
      ...item,
      startFlicks:
        hit.newClip.startFlicks + sourceToTimelineOffset(sPts - hit.sourceStartFlicks, speed),
      anchor: { clipId: hit.newClip.id, sourcePtsFlicks: sPts },
    },
  };
}

/** Re-binds or detaches Eq. 3 `ContentAnchor` references across ALL non-`main` tracks. */
export function rebindAnchoredTracks(
  model: TimelineViewModel,
  mainTrackId: string,
  affectedClipIds: ReadonlySet<string>,
  slices: readonly SliceMapping[],
): readonly ReplaceTrackUpdate[] {
  const updates: ReplaceTrackUpdate[] = [];
  for (const track of model.tracks) {
    if (track.trackId === mainTrackId) continue;
    let changed = false;
    const nextItems = track.items.map((item) => {
      const res = rebindAnchorItem(item, affectedClipIds, slices);
      if (res.changed) changed = true;
      return res.item;
    });
    if (changed) updates.push({ trackId: track.trackId, trackKind: track.kind, items: nextItems });
  }
  return updates;
}

function finalizeTrackUpdates(
  model: TimelineViewModel,
  mainTrack: TimelineTrackView,
  nextMainItems: readonly TimelineItemView[],
  slices: readonly SliceMapping[],
  affectedIds: ReadonlySet<string>,
  excisedCount: number,
): RoughCutResult {
  if (nextMainItems.length === 0) {
    return { ok: false, message: "Cannot remove the entire clip — at least 1 frame must remain." };
  }
  const anchorUpdates = rebindAnchoredTracks(model, mainTrack.trackId, affectedIds, slices);
  const lockedHit = anchorUpdates.find(
    (u) => model.tracks.find((t) => t.trackId === u.trackId)?.locked === true,
  );
  if (lockedHit !== undefined) {
    return { ok: false, message: "Unlock anchored track(s) before modifying Video 1." };
  }
  const hints: Record<string, Partial<TimelineItemView>> = {};
  for (const item of nextMainItems) {
    hints[item.id] = {
      label: item.label,
      ...(item.sourceId !== undefined ? { sourceId: item.sourceId } : {}),
    };
  }
  return {
    ok: true,
    updates: [
      { trackId: mainTrack.trackId, trackKind: mainTrack.kind, items: nextMainItems },
      ...anchorUpdates,
    ],
    excisedCount,
    keptDurationFlicks: nextMainItems.reduce((sum, i) => sum + i.durationFlicks, 0),
    hints,
  };
}

interface CutCursorState {
  cursor: number;
  seq: number;
  readonly takenIds: Set<string>;
  readonly slices: SliceMapping[];
  readonly nextMainItems: TimelineItemView[];
  readonly affectedIds: Set<string>;
}

function sliceSingleMainItem(
  item: TimelineItemView,
  assetSha256: string,
  merged: readonly SourceRange[],
  minDur: number,
  prefix: string,
  state: CutCursorState,
): void {
  if (item.kind !== "clip" || item.assetId !== assetSha256) {
    state.nextMainItems.push({ ...item, startFlicks: state.cursor });
    state.cursor += item.durationFlicks;
    return;
  }
  const speed = item.speedMultiplier ?? 1;
  const srcIn = item.sourceInFlicks ?? 0;
  const srcOut = srcIn + timelineToSourceOffset(item.durationFlicks, speed);
  const kept = subtractSourceRanges({ startFlicks: srcIn, endFlicks: srcOut }, merged);
  state.affectedIds.add(item.id);
  for (const seg of kept) {
    const dur = sourceToTimelineOffset(seg.endFlicks - seg.startFlicks, speed);
    if (dur < minDur) continue;
    state.seq += 1;
    const newClip: TimelineItemView = {
      ...item,
      id: makeUniqueSliceId(prefix, item.id, state.seq, state.takenIds),
      startFlicks: state.cursor,
      durationFlicks: dur,
      sourceInFlicks: seg.startFlicks,
    };
    state.slices.push({
      origClipId: item.id,
      newClip,
      sourceStartFlicks: seg.startFlicks,
      sourceEndFlicks: seg.endFlicks,
    });
    state.nextMainItems.push(newClip);
    state.cursor += dur;
  }
}

function buildCutResult(
  model: TimelineViewModel,
  transcript: TranscriptDocumentData,
  cuts: readonly SourceRange[],
  excisedCount: number,
  prefix: string,
): RoughCutResult {
  const mainTrack = model.tracks.find((t) => t.kind === "main");
  if (mainTrack === undefined) return { ok: false, message: "No Video 1 track found." };
  if (mainTrack.locked === true) {
    return { ok: false, message: "Unlock Video 1 to apply transcript edits." };
  }
  const merged = mergeSourceRanges(cuts);
  if (merged.length === 0) return { ok: false, message: "Nothing matched to remove." };
  const state: CutCursorState = {
    cursor: 0,
    seq: 0,
    takenIds: collectModelIds(model),
    slices: [],
    nextMainItems: [],
    affectedIds: new Set<string>(),
  };
  const minDur = frameStepFlicks(model);
  for (const item of mainTrack.items) {
    sliceSingleMainItem(item, transcript.assetSha256, merged, minDur, prefix, state);
  }
  return finalizeTrackUpdates(
    model,
    mainTrack,
    state.nextMainItems,
    state.slices,
    state.affectedIds,
    excisedCount,
  );
}

/** Compiles deleting transcript words into one atomic Split + RippleDelete batch. */
export function compileDeleteWords(args: {
  readonly model: TimelineViewModel;
  readonly transcript: TranscriptDocumentData;
  readonly wordIds: readonly string[];
}): RoughCutResult {
  const target = new Set(args.wordIds);
  const cuts: SourceRange[] = args.transcript.words
    .filter((w) => target.has(w.wordId))
    .map((w) => ({ startFlicks: w.startFlicks, endFlicks: w.endFlicks }));
  return buildCutResult(args.model, args.transcript, cuts, cuts.length, "rc");
}

/** Compiles silence excision strictly enforcing `paddingMs` in `[30, 150] ms` (`REQ-SEM-02`). */
export function compileExciseSilences(args: {
  readonly model: TimelineViewModel;
  readonly transcript: TranscriptDocumentData;
  readonly paddingMs: number;
  readonly minSilenceDurationMs: number;
}): RoughCutResult {
  if (
    !Number.isFinite(args.paddingMs) ||
    args.paddingMs < MIN_SILENCE_PADDING_MS ||
    args.paddingMs > MAX_SILENCE_PADDING_MS
  ) {
    return {
      ok: false,
      message: `Silence padding must be between ${MIN_SILENCE_PADDING_MS} and ${MAX_SILENCE_PADDING_MS} ms.`,
    };
  }
  const padFlicks = Math.round(args.paddingMs * MS_FLICKS);
  const minFlicks = Math.round(Math.max(0, args.minSilenceDurationMs) * MS_FLICKS);
  const step = frameStepFlicks(args.model);
  const cuts: SourceRange[] = [];
  for (const s of args.transcript.silences) {
    if (s.endFlicks - s.startFlicks < minFlicks) continue;
    const cutStart = s.startFlicks + padFlicks;
    const cutEnd = s.endFlicks - padFlicks;
    if (cutEnd - cutStart >= step) cuts.push({ startFlicks: cutStart, endFlicks: cutEnd });
  }
  if (cuts.length === 0) return { ok: false, message: "No qualifying silences found." };
  return buildCutResult(args.model, args.transcript, cuts, cuts.length, "sil");
}

function buildReorderedRun(
  template: TimelineItemView,
  words: TranscriptDocumentData["words"],
  orderedWordIds: readonly string[],
  minDur: number,
  takenIds: Set<string>,
  startCursor: number,
): {
  readonly items: TimelineItemView[];
  readonly slices: SliceMapping[];
  readonly endCursor: number;
} {
  const byId = new Map(words.map((w) => [w.wordId, w]));
  const speed = template.speedMultiplier ?? 1;
  const items: TimelineItemView[] = [];
  const slices: SliceMapping[] = [];
  let cursor = startCursor;
  let seq = 0;
  for (const wid of orderedWordIds) {
    const word = byId.get(wid);
    if (word === undefined) continue;
    const dur = sourceToTimelineOffset(word.endFlicks - word.startFlicks, speed);
    if (dur < minDur) continue;
    seq += 1;
    const newClip: TimelineItemView = {
      ...template,
      id: makeUniqueSliceId("ord", word.wordId, seq, takenIds),
      startFlicks: cursor,
      durationFlicks: dur,
      sourceInFlicks: word.startFlicks,
    };
    slices.push({
      origClipId: template.id,
      newClip,
      sourceStartFlicks: word.startFlicks,
      sourceEndFlicks: word.endFlicks,
    });
    items.push(newClip);
    cursor += dur;
  }
  return { items, slices, endCursor: cursor };
}

/** Compiles reordering transcript words into a bijective contiguous magnetic sequence batch. */
export function compileReorderSegments(args: {
  readonly model: TimelineViewModel;
  readonly transcript: TranscriptDocumentData;
  readonly orderedWordIds: readonly string[];
}): RoughCutResult {
  const mainTrack = args.model.tracks.find((t) => t.kind === "main");
  if (mainTrack === undefined) return { ok: false, message: "No Video 1 track found." };
  if (mainTrack.locked === true) return { ok: false, message: "Unlock Video 1 to reorder words." };
  const matching = mainTrack.items.filter(
    (i) => i.kind === "clip" && i.assetId === args.transcript.assetSha256,
  );
  const template = matching[0];
  if (template === undefined) return { ok: false, message: "Matching clip not found on Video 1." };
  const affectedIds = new Set(matching.map((c) => c.id));
  const takenIds = collectModelIds(args.model);
  const minDur = frameStepFlicks(args.model);
  const nextMainItems: TimelineItemView[] = [];
  let slices: SliceMapping[] = [];
  let cursor = 0;
  let emitted = false;
  for (const item of mainTrack.items) {
    if (!affectedIds.has(item.id)) {
      nextMainItems.push({ ...item, startFlicks: cursor });
      cursor += item.durationFlicks;
    } else if (!emitted) {
      emitted = true;
      const run = buildReorderedRun(
        template,
        args.transcript.words,
        args.orderedWordIds,
        minDur,
        takenIds,
        cursor,
      );
      nextMainItems.push(...run.items);
      slices = run.slices;
      cursor = run.endCursor;
    }
  }
  return finalizeTrackUpdates(args.model, mainTrack, nextMainItems, slices, affectedIds, 0);
}
