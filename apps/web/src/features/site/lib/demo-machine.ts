import {
  type AccentId,
  type AspectId,
  DEMO_ACCENT_IDS,
  DEMO_ASPECT_IDS,
  DEMO_CAPTIONS,
  DEMO_CLIPS,
  DEMO_GAPS,
  DEMO_TOTAL_CLIP_SEC,
  DEMO_TOTAL_GAP_SEC,
  type DemoCaptionSpec,
  type DemoClipId,
  type DemoGapId,
  type DemoPhase,
  getCaptionSpec,
  getClipSpec,
  getGapSpec,
} from "../data/demo";
import { isRecipeId, type RecipeId } from "../data/recipes";

export interface DemoState {
  phase: DemoPhase;
  recipeId: RecipeId;
  accentId: AccentId;
  aspectId: AspectId;
  playheadSec: number;
  isPlaying: boolean;
}

export interface TimelineClipItem {
  kind: "clip";
  id: DemoClipId;
  startSec: number;
  endSec: number;
  durationSec: number;
  sourceInSec: number;
}

export interface TimelineGapItem {
  kind: "gap";
  id: DemoGapId;
  startSec: number;
  endSec: number;
  durationSec: number;
  afterClipId: DemoClipId;
}

export type TimelineItem = TimelineClipItem | TimelineGapItem;

export interface DemoTimeline {
  items: TimelineItem[];
  durationSec: number;
  isTightened: boolean;
}

export type ActivePlayback =
  | {
      kind: "clip";
      clipId: DemoClipId;
      sourceTimeSec: number;
      offsetSec: number;
      item: TimelineClipItem;
    }
  | {
      kind: "gap";
      gapId: DemoGapId;
      offsetSec: number;
      item: TimelineGapItem;
    };

export const DEFAULT_RECIPE_ID: RecipeId = "founder-explainer";
export const DEFAULT_ACCENT_ID: AccentId = "iris";
export const DEFAULT_ASPECT_ID: AspectId = "16:9";

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function createInitialDemoState(): DemoState {
  return {
    phase: "raw",
    recipeId: DEFAULT_RECIPE_ID,
    accentId: DEFAULT_ACCENT_ID,
    aspectId: DEFAULT_ASPECT_ID,
    playheadSec: 0,
    isPlaying: false,
  };
}

function buildRawTimeline(): TimelineItem[] {
  const items: TimelineItem[] = [];
  let cursor = 0;
  for (const clip of DEMO_CLIPS) {
    const clipStart = cursor;
    const clipEnd = round3(clipStart + clip.durationSec);
    items.push({
      kind: "clip",
      id: clip.id,
      startSec: round3(clipStart),
      endSec: clipEnd,
      durationSec: clip.durationSec,
      sourceInSec: clip.inSec,
    });
    cursor = clipEnd;
    const gap = DEMO_GAPS.find((candidate) => candidate.afterClipId === clip.id);
    if (gap) {
      const gapEnd = round3(cursor + gap.durationSec);
      items.push({
        kind: "gap",
        id: gap.id,
        startSec: round3(cursor),
        endSec: gapEnd,
        durationSec: gap.durationSec,
        afterClipId: gap.afterClipId,
      });
      cursor = gapEnd;
    }
  }
  return items;
}

function buildTightenedTimeline(): TimelineItem[] {
  const items: TimelineItem[] = [];
  let cursor = 0;
  for (const clip of DEMO_CLIPS) {
    const clipStart = cursor;
    const clipEnd = round3(clipStart + clip.durationSec);
    items.push({
      kind: "clip",
      id: clip.id,
      startSec: round3(clipStart),
      endSec: clipEnd,
      durationSec: clip.durationSec,
      sourceInSec: clip.inSec,
    });
    cursor = clipEnd;
  }
  return items;
}

const RAW_TIMELINE = buildRawTimeline();
const TIGHTENED_TIMELINE = buildTightenedTimeline();

export const RAW_DURATION_SEC = round3(DEMO_TOTAL_CLIP_SEC + DEMO_TOTAL_GAP_SEC);
export const TIGHTENED_DURATION_SEC = round3(DEMO_TOTAL_CLIP_SEC);
export const SAVED_DURATION_SEC = round3(DEMO_TOTAL_GAP_SEC);
export const CAPTION_COUNT = DEMO_CAPTIONS.length;

export function getTimeline(state: Pick<DemoState, "phase">): DemoTimeline {
  const isTightened = state.phase === "tightened";
  return {
    items: isTightened ? TIGHTENED_TIMELINE : RAW_TIMELINE,
    durationSec: isTightened ? TIGHTENED_DURATION_SEC : RAW_DURATION_SEC,
    isTightened,
  };
}

export function getTimelineDuration(state: Pick<DemoState, "phase">): number {
  return state.phase === "tightened" ? TIGHTENED_DURATION_SEC : RAW_DURATION_SEC;
}

export function clampPlayhead(seconds: number, durationSec: number): number {
  if (!Number.isFinite(seconds)) return 0;
  return round3(Math.min(Math.max(seconds, 0), durationSec));
}

export function getActivePlayback(state: DemoState): ActivePlayback {
  const timeline = getTimeline(state);
  const t = clampPlayhead(state.playheadSec, timeline.durationSec);
  const item = timeline.items.find((candidate) => t < candidate.endSec) ?? timeline.items.at(-1);

  if (!item) {
    throw new Error("Demo timeline is empty");
  }

  if (item.kind === "gap") {
    return {
      kind: "gap",
      gapId: item.id,
      offsetSec: round3(Math.max(0, Math.min(item.durationSec, t - item.startSec))),
      item,
    };
  }

  const offsetSec = round3(Math.max(0, Math.min(item.durationSec, t - item.startSec)));
  const spec = getClipSpec(item.id);
  return {
    kind: "clip",
    clipId: item.id,
    sourceTimeSec: round3(spec.inSec + offsetSec),
    offsetSec,
    item,
  };
}

export function getActiveCaption(state: DemoState): DemoCaptionSpec | null {
  const active = getActivePlayback(state);
  if (active.kind !== "clip") return null;
  const caption = getCaptionSpec(active.clipId);
  const durationSec = active.item.durationSec;
  const visibleFrom = caption.insetStartSec;
  const visibleTo = durationSec - caption.insetEndSec;
  return active.offsetSec >= visibleFrom && active.offsetSec <= visibleTo ? caption : null;
}

export function getGapById(id: DemoGapId) {
  return getGapSpec(id);
}

export function mapPlayheadToTightened(rawSec: number): number {
  const clamped = clampPlayhead(rawSec, RAW_DURATION_SEC);
  let newTime = 0;
  for (const item of RAW_TIMELINE) {
    if (clamped < item.endSec) {
      if (item.kind === "clip") return round3(newTime + (clamped - item.startSec));
      return round3(newTime);
    }
    if (item.kind === "clip") newTime = round3(newTime + item.durationSec);
  }
  return TIGHTENED_DURATION_SEC;
}

export function play(state: DemoState): DemoState {
  const duration = getTimelineDuration(state);
  const atEnd = state.playheadSec >= duration - 0.02;
  return { ...state, isPlaying: true, playheadSec: atEnd ? 0 : state.playheadSec };
}

export function pause(state: DemoState): DemoState {
  return state.isPlaying ? { ...state, isPlaying: false } : state;
}

export function seek(state: DemoState, seconds: number): DemoState {
  const duration = getTimelineDuration(state);
  return { ...state, playheadSec: clampPlayhead(seconds, duration) };
}

export function advance(state: DemoState, deltaSec: number): DemoState {
  if (!state.isPlaying || !Number.isFinite(deltaSec) || deltaSec <= 0) return state;
  const duration = getTimelineDuration(state);
  const next = state.playheadSec + deltaSec;
  if (next >= duration) {
    return { ...state, playheadSec: duration, isPlaying: false };
  }
  return { ...state, playheadSec: round3(next) };
}

export function proposeTighten(state: DemoState): DemoState {
  if (state.phase !== "raw") return state;
  return { ...state, phase: "review", isPlaying: false };
}

export function discardDiff(state: DemoState): DemoState {
  if (state.phase !== "review") return state;
  return { ...state, phase: "raw", isPlaying: false };
}

export function applyTighten(state: DemoState): DemoState {
  if (state.phase !== "review") return state;
  return {
    ...state,
    phase: "tightened",
    isPlaying: false,
    playheadSec: mapPlayheadToTightened(state.playheadSec),
  };
}

export function setRecipe(state: DemoState, recipeId: RecipeId): DemoState {
  return isRecipeId(recipeId) && state.recipeId !== recipeId ? { ...state, recipeId } : state;
}

export function isValidAspect(value: string | null | undefined): value is AspectId {
  return typeof value === "string" && (DEMO_ASPECT_IDS as readonly string[]).includes(value);
}

export function isValidAccent(value: string | null | undefined): value is AccentId {
  return typeof value === "string" && (DEMO_ACCENT_IDS as readonly string[]).includes(value);
}

export function setAspect(state: DemoState, aspectId: AspectId): DemoState {
  return aspectId !== state.aspectId ? { ...state, aspectId } : state;
}

export function setAccent(state: DemoState, accentId: AccentId): DemoState {
  return state.accentId !== accentId ? { ...state, accentId } : state;
}

export function resetDemo(): DemoState {
  return createInitialDemoState();
}
