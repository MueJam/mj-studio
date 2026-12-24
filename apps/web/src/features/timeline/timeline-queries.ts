import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { frameFlicks } from "./timeline-geometry";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "./types";

export interface ClipLocation {
  readonly track: TimelineTrackView;
  readonly trackIndex: number;
  readonly item: TimelineItemView;
}

export function findClipLocation(model: TimelineViewModel, clipId: string): ClipLocation | null {
  for (let trackIndex = 0; trackIndex < model.tracks.length; trackIndex += 1) {
    const track = model.tracks[trackIndex];
    if (track === undefined) continue;
    const item = track.items.find((candidate) => candidate.id === clipId);
    if (item !== undefined) return { track, trackIndex, item };
  }
  return null;
}

export function findTrack(model: TimelineViewModel, trackId: string): TimelineTrackView | null {
  return model.tracks.find((track) => track.trackId === trackId) ?? null;
}

export function findTrackByKind(
  model: TimelineViewModel,
  kind: TimelineTrackView["kind"],
): TimelineTrackView | null {
  return model.tracks.find((track) => track.kind === kind) ?? null;
}

export function trackEndFlicks(track: TimelineTrackView): number {
  return track.items.reduce(
    (end, item) => Math.max(end, item.startFlicks + item.durationFlicks),
    0,
  );
}

export function allItemIds(model: TimelineViewModel): Set<string> {
  const ids = new Set<string>();
  for (const track of model.tracks) {
    for (const item of track.items) ids.add(item.id);
  }
  return ids;
}

export function uniqueTimelineId(
  model: TimelineViewModel,
  baseId: string,
  suffix = "copy",
): string {
  const clean = baseId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 96) || "clip";
  const ids = allItemIds(model);
  let candidate = `${clean}-${suffix}`;
  let counter = 1;
  while (ids.has(candidate)) {
    counter += 1;
    candidate = `${clean}-${suffix}-${counter}`;
  }
  return candidate;
}

export function uniqueTrackId(model: TimelineViewModel, kind: string): string {
  const existing = new Set(model.tracks.map((track) => track.trackId));
  let counter = 1;
  let candidate = `trk-${kind}-${counter}`;
  while (existing.has(candidate)) {
    counter += 1;
    candidate = `trk-${kind}-${counter}`;
  }
  return candidate;
}

export function stepFlicksFor(model: TimelineViewModel): number {
  return frameFlicks(model.fpsNum, model.fpsDen);
}

export function frameDurationFlicks(model: TimelineViewModel): number {
  return Math.round((FLICKS_PER_SECOND * Math.max(1, model.fpsDen)) / Math.max(1, model.fpsNum));
}

export function quantizeToFrame(flicks: number, model: TimelineViewModel): number {
  const step = stepFlicksFor(model);
  const safe = Number.isFinite(flicks) ? Math.max(0, flicks) : 0;
  return Math.round(safe / step) * step;
}

export function clampTimelineFlicks(flicks: number, maxFlicks: number): number {
  if (!Number.isFinite(flicks)) return 0;
  return Math.min(Math.max(0, Math.round(flicks)), Math.max(0, Math.round(maxFlicks)));
}

export function mediaTrackKindFor(
  kind: "video" | "image" | "audio" | "caption",
): TimelineTrackView["kind"] {
  if (kind === "audio") return "audio";
  if (kind === "caption") return "caption";
  return "main";
}

export function trackKindCode(kind: TimelineTrackView["kind"]): number {
  switch (kind) {
    case "main":
      return 0;
    case "overlay":
      return 1;
    case "audio":
      return 2;
    case "caption":
      return 3;
  }
}

export function fitModeCode(fitMode: "contain" | "cover" | "native"): number {
  if (fitMode === "cover") return 1;
  if (fitMode === "native") return 2;
  return 0;
}

export function transformF64(transform: {
  readonly positionNorm: { readonly xNorm: number; readonly yNorm: number };
  readonly anchorNorm: { readonly xNorm: number; readonly yNorm: number };
  readonly scale: { readonly x: number; readonly y: number };
  readonly rotationRad: number;
  readonly opacityNorm: number;
}): number[] {
  return [
    transform.positionNorm.xNorm,
    transform.positionNorm.yNorm,
    transform.anchorNorm.xNorm,
    transform.anchorNorm.yNorm,
    transform.scale.x,
    transform.scale.y,
    transform.rotationRad,
    transform.opacityNorm,
  ];
}

export function colorSpaceCode(colorSpace: TimelineViewModel["colorSpace"]): number {
  if (colorSpace === "bt2020_pq") return 1;
  if (colorSpace === "bt2020_hlg") return 2;
  return 0;
}

export function audioRoleCode(role: TimelineItemView["audioRole"]): number {
  if (role === "voice") return 0;
  if (role === "music") return 1;
  return 2;
}

export interface MainReorderTarget {
  readonly originalIndex: number;
  readonly targetIndex: number;
  readonly slotStartFlicks: number;
}

export function findMainReorderTarget(
  track: TimelineTrackView,
  clipId: string,
  requestedStartFlicks: number,
): MainReorderTarget | null {
  const originalIndex = track.items.findIndex((item) => item.id === clipId);
  if (originalIndex < 0) return null;
  const others = track.items.filter((item) => item.id !== clipId);
  let targetIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  let cursor = 0;
  for (let index = 0; index <= others.length; index += 1) {
    const distance = Math.abs(cursor - requestedStartFlicks);
    if (distance < bestDistance) {
      bestDistance = distance;
      targetIndex = index;
    }
    const item = others[index];
    if (item !== undefined) cursor += item.durationFlicks;
  }
  let slotStartFlicks = 0;
  for (let index = 0; index < targetIndex; index += 1) {
    slotStartFlicks += others[index]?.durationFlicks ?? 0;
  }
  return { originalIndex, targetIndex, slotStartFlicks };
}
