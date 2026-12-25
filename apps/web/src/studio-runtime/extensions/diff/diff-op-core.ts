import type { ClipSpec, SpatialTransform } from "@muejam/sdk";
import { formatSmpteTimecode } from "../../timeline/time-format";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  TimelineViewModel,
} from "../../timeline/types";
import type { TimelineDiffRow } from "./diff-types";

export interface ProjectionState {
  tracks: TimelineTrackView[];
  readonly rows: TimelineDiffRow[];
  readonly dirtyTrackIds: Set<string>;
  readonly hints: Record<string, Partial<TimelineItemView>>;
  readonly fpsNum: number;
  readonly fpsDen: number;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  blockedReason: string | null;
  recipeAspect?: "16:9" | "9:16" | "1:1" | "4:5";
}

export function tc(flicks: number, s: ProjectionState): string {
  return formatSmpteTimecode(Math.max(0, flicks), s.fpsNum, s.fpsDen);
}

export function rangeOf(item: TimelineItemView): readonly [number, number] {
  return [item.startFlicks, item.startFlicks + item.durationFlicks];
}

export function toTransformView(t: SpatialTransform): TimelineTransformView {
  return {
    positionNorm: { xNorm: t.positionNorm.xNorm, yNorm: t.positionNorm.yNorm },
    anchorNorm: { xNorm: t.anchorNorm.xNorm, yNorm: t.anchorNorm.yNorm },
    scale: { x: t.scale.x, y: t.scale.y },
    rotationRad: t.rotationRad,
    fitMode: t.fitMode,
    opacityNorm: t.opacityNorm,
  };
}

export function clipSpecToItem(spec: ClipSpec): TimelineItemView {
  return {
    id: spec.clipId,
    kind: "clip",
    label: spec.captionText ?? spec.clipId,
    mediaKind: spec.mediaKind === "vector" ? "image" : spec.mediaKind,
    ...(spec.assetSha256 !== undefined ? { assetId: spec.assetSha256 } : {}),
    startFlicks: spec.startFlicks,
    durationFlicks: spec.durationFlicks,
    sourceInFlicks: spec.sourceInFlicks,
    speedMultiplier: spec.speedMultiplier,
    gainLinear: spec.gainLinear ?? 1,
    ...(spec.transform !== undefined ? { transform: toTransformView(spec.transform) } : {}),
    ...(spec.anchor !== undefined
      ? { anchor: { clipId: spec.anchor.clipId, sourcePtsFlicks: spec.anchor.sourcePtsFlicks } }
      : {}),
    ...(spec.captionText !== undefined ? { captionText: spec.captionText } : {}),
  };
}

export function findTrack(s: ProjectionState, trackId: string): TimelineTrackView | undefined {
  return s.tracks.find((t) => t.trackId === trackId);
}

export function findClip(
  s: ProjectionState,
  clipId: string,
): { readonly track: TimelineTrackView; readonly item: TimelineItemView } | undefined {
  for (const track of s.tracks) {
    const item = track.items.find((c) => c.id === clipId);
    if (item !== undefined) return { track, item };
  }
  return undefined;
}

export function markBlocked(
  s: ProjectionState,
  trackId: string,
  opIndex: number,
  reason: string,
): void {
  if (s.blockedReason === null) s.blockedReason = reason;
  s.rows.push({
    id: `op-${opIndex}-blocked`,
    kind: "modify",
    trackId,
    summary: reason,
    opIndex,
    severity: "blocked",
  });
}

export function replaceTrackItems(
  s: ProjectionState,
  trackId: string,
  items: readonly TimelineItemView[],
): void {
  s.tracks = s.tracks.map((t) => (t.trackId === trackId ? { ...t, items } : t));
  s.dirtyTrackIds.add(trackId);
}

export function sortItems(items: readonly TimelineItemView[]): TimelineItemView[] {
  return [...items].sort((a, b) => a.startFlicks - b.startFlicks || a.id.localeCompare(b.id));
}

export function repackMain(items: readonly TimelineItemView[]): TimelineItemView[] {
  let cursor = 0;
  return items.map((item) => {
    const next = { ...item, startFlicks: cursor };
    cursor += item.durationFlicks;
    return next;
  });
}

export function createProjectionState(model: TimelineViewModel): ProjectionState {
  return {
    tracks: model.tracks.map((t) => ({ ...t, items: [...t.items] })),
    rows: [],
    dirtyTrackIds: new Set<string>(),
    hints: {},
    fpsNum: model.fpsNum,
    fpsDen: model.fpsDen,
    addedCount: 0,
    removedCount: 0,
    modifiedCount: 0,
    blockedReason: null,
  };
}

function updateTrackAnchors(
  track: TimelineTrackView,
  removedClipId: string,
  mode: "detach" | "cascade_delete",
): TimelineItemView[] {
  if (mode === "cascade_delete") {
    return track.items.filter((item) => item.anchor?.clipId !== removedClipId);
  }
  return track.items.map((item) => {
    if (item.anchor?.clipId !== removedClipId) return item;
    const { anchor: _a, ...detached } = item;
    return detached;
  });
}

export function reconcileRemovedParentAnchors(
  s: ProjectionState,
  removedClipId: string,
  policy: "detach" | "cascade_delete" | undefined,
  opIndex: number,
): void {
  const mode = policy ?? "detach";
  for (const track of s.tracks) {
    if (track.kind === "main") continue;
    if (!track.items.some((item) => item.anchor?.clipId === removedClipId)) continue;
    if (track.locked === true) {
      markBlocked(s, track.trackId, opIndex, `Locked track "${track.label}" holds anchored clip.`);
      return;
    }
    replaceTrackItems(s, track.trackId, updateTrackAnchors(track, removedClipId, mode));
    s.rows.push({
      id: `op-${opIndex}-anchor-${track.trackId}`,
      kind: "modify",
      trackId: track.trackId,
      summary:
        mode === "cascade_delete"
          ? `Cascade-deleted anchored clip(s) on ${track.label}`
          : `Detached anchored clip(s) on ${track.label}`,
      opIndex,
      severity: "warn",
    });
  }
}
