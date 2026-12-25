import { FLICKS_PER_SECOND } from "@muejam/sdk";

export const MIN_SPIKE_ZOOM = 0.25;
export const MAX_SPIKE_ZOOM = 8;
export const DEFAULT_SPIKE_PX_PER_SEC = 48;
export const MIN_SPIKE_CLIP_FRAMES = 1;
export const SPIKE_FPS = 30;
export const SPIKE_FRAME_FLICKS = Math.round(FLICKS_PER_SECOND / SPIKE_FPS);

export interface SpikeClip {
  readonly id: string;
  readonly label: string;
  readonly startFlicks: number;
  readonly durationFlicks: number;
}

export interface TouchSpikeState {
  readonly clips: readonly SpikeClip[];
  readonly selectedClipId: string;
  readonly playheadFlicks: number;
  readonly durationFlicks: number;
  readonly zoom: number;
}

export function createInitialSpikeState(durationSec = 16): TouchSpikeState {
  const dur = Math.round(durationSec * FLICKS_PER_SECOND);
  const clipA: SpikeClip = {
    id: "clip-a",
    label: "A-Roll Intro",
    startFlicks: 0,
    durationFlicks: Math.round(6 * FLICKS_PER_SECOND),
  };
  const clipB: SpikeClip = {
    id: "clip-b",
    label: "Cutaway B",
    startFlicks: Math.round(6 * FLICKS_PER_SECOND),
    durationFlicks: Math.round(5 * FLICKS_PER_SECOND),
  };
  const clipC: SpikeClip = {
    id: "clip-c",
    label: "Outro Card",
    startFlicks: Math.round(11 * FLICKS_PER_SECOND),
    durationFlicks: Math.round(5 * FLICKS_PER_SECOND),
  };
  return {
    clips: [clipA, clipB, clipC],
    selectedClipId: clipA.id,
    playheadFlicks: 0,
    durationFlicks: dur,
    zoom: 1,
  };
}

export function clampFlicks(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function selectSpikeClip(state: TouchSpikeState, clipId: string): TouchSpikeState {
  if (!state.clips.some((c) => c.id === clipId)) return state;
  return { ...state, selectedClipId: clipId };
}

/**
 * Scrubs playhead using LTR +x time axis regardless of UI locale (standard for Arabic NLEs).
 */
export function scrubSpikePlayhead(
  state: TouchSpikeState,
  deltaPx: number,
  pxPerSecond = DEFAULT_SPIKE_PX_PER_SEC,
): TouchSpikeState {
  const effPxPerSec = Math.max(1, pxPerSecond * state.zoom);
  const deltaFlicks = (deltaPx / effPxPerSec) * FLICKS_PER_SECOND;
  return {
    ...state,
    playheadFlicks: clampFlicks(state.playheadFlicks + deltaFlicks, 0, state.durationFlicks),
  };
}

export function setSpikePlayheadSec(state: TouchSpikeState, seconds: number): TouchSpikeState {
  const raw = Number.isFinite(seconds) ? seconds * FLICKS_PER_SECOND : 0;
  return {
    ...state,
    playheadFlicks: clampFlicks(raw, 0, state.durationFlicks),
  };
}

/** Trims selected clip edge with zero negative start and >= 1 frame duration invariant. */
export function trimSpikeClipEdge(
  state: TouchSpikeState,
  clipId: string,
  edge: "start" | "end",
  deltaFlicks: number,
): TouchSpikeState {
  const minDur = MIN_SPIKE_CLIP_FRAMES * SPIKE_FRAME_FLICKS;
  const nextClips = state.clips.map((clip) => {
    if (clip.id !== clipId) return clip;
    if (edge === "start") {
      const endFlicks = clip.startFlicks + clip.durationFlicks;
      const nextStart = clampFlicks(clip.startFlicks + deltaFlicks, 0, endFlicks - minDur);
      return { ...clip, startFlicks: nextStart, durationFlicks: endFlicks - nextStart };
    }
    const maxDur = Math.max(minDur, state.durationFlicks - clip.startFlicks);
    const nextDur = clampFlicks(clip.durationFlicks + deltaFlicks, minDur, maxDur);
    return { ...clip, durationFlicks: nextDur };
  });
  return { ...state, clips: nextClips };
}

export function zoomSpikeTimeline(state: TouchSpikeState, factor: number): TouchSpikeState {
  if (!Number.isFinite(factor) || factor <= 0) return state;
  const raw = Math.round(state.zoom * factor * 100) / 100;
  return { ...state, zoom: Math.max(MIN_SPIKE_ZOOM, Math.min(MAX_SPIKE_ZOOM, raw)) };
}

export function formatSpikeTimecode(flicks: number): string {
  const safeSec = Math.max(0, flicks / FLICKS_PER_SECOND);
  const mins = Math.floor(safeSec / 60);
  const secs = Math.floor(safeSec % 60);
  const frames = Math.floor((safeSec - Math.floor(safeSec)) * SPIKE_FPS);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(frames).padStart(2, "0")}`;
}
