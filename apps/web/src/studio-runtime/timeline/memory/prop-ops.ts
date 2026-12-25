import { TimelineKernelError } from "../kernel-types";
import type { DraftItem } from "./draft-types";
import {
  findClipById,
  findClipLocation,
  type KernelState,
  mutateState,
  requireUnlocked,
  trimAnchor,
} from "./kernel-state";

const FIT_MODES: readonly ("contain" | "cover" | "native")[] = ["contain", "cover", "native"];

function replaceItem(
  state: KernelState,
  label: string,
  clipId: string,
  updater: (item: DraftItem) => DraftItem,
  policyCode?: number,
): void {
  mutateState(
    state,
    label,
    (draft) => {
      const location = findClipLocation(draft, clipId);
      if (location.item.kind !== "clip") throw new TimelineKernelError("expected clip");
      requireUnlocked(location.track);
      const updated = updater(location.item);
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

export function setClipTransformOp(
  state: KernelState,
  clipId: string,
  transformF64: readonly number[],
  fitModeCode: number,
): void {
  if (transformF64.length !== 8) {
    throw new TimelineKernelError("transform_f64 must have length 8");
  }
  const fitMode = FIT_MODES[fitModeCode];
  if (fitMode === undefined) throw new TimelineKernelError("unknown fit mode code");
  for (const value of transformF64) {
    if (!Number.isFinite(value)) throw new TimelineKernelError("non-finite transform value");
  }
  const [px = 0, py = 0, ax = 0, ay = 0, sx = 1, sy = 1, rot = 0, opacity = 1] = transformF64;
  replaceItem(state, "set_clip_transform", clipId, (item) => {
    if (item.mediaKind === "audio") {
      throw new TimelineKernelError("clip payload does not support transforms");
    }
    return {
      ...item,
      transform: {
        positionNorm: { xNorm: px, yNorm: py },
        anchorNorm: { xNorm: ax, yNorm: ay },
        scale: { x: sx, y: sy },
        rotationRad: rot,
        fitMode,
        opacityNorm: opacity,
      },
    };
  });
}

export function setClipSpeedOp(state: KernelState, clipId: string, speedMultiplier: number): void {
  if (!Number.isFinite(speedMultiplier) || speedMultiplier < 0.0625 || speedMultiplier > 64) {
    throw new TimelineKernelError("speed_multiplier out of range");
  }
  replaceItem(
    state,
    "set_clip_speed",
    clipId,
    (item) => {
      if (item.mediaKind !== "video" && item.mediaKind !== "audio") {
        throw new TimelineKernelError("clip payload does not support speed");
      }
      return { ...item, speedMultiplier };
    },
    0,
  );
}

export function setClipGainOp(
  state: KernelState,
  clipId: string,
  gainLinear: number,
  audioMuted: boolean | undefined,
): void {
  if (!Number.isFinite(gainLinear) || gainLinear < 0 || gainLinear > 16) {
    throw new TimelineKernelError("gain out of range");
  }
  replaceItem(state, "set_clip_gain", clipId, (item) => {
    const kind = item.mediaKind;
    if (kind !== "video" && kind !== "audio") {
      throw new TimelineKernelError("clip payload does not support gain");
    }
    return {
      ...item,
      gainLinear,
      ...(kind === "video" && audioMuted !== undefined ? { audioMuted } : {}),
    };
  });
}

export function setClipCaptionTextOp(state: KernelState, clipId: string, text: string): void {
  if (text.trim().length === 0) throw new TimelineKernelError("caption text must not be empty");
  replaceItem(state, "set_clip_caption_text", clipId, (item) => {
    if (item.mediaKind !== "caption") {
      throw new TimelineKernelError("clip payload is not a caption");
    }
    return { ...item, captionText: text, label: text };
  });
}

export function setClipCaptionStyleOp(
  state: KernelState,
  clipId: string,
  fontFamily: string,
  fontSizePx: number,
): void {
  if (fontFamily.trim().length === 0 || !Number.isFinite(fontSizePx) || fontSizePx <= 0) {
    throw new TimelineKernelError("invalid caption style");
  }
  replaceItem(state, "set_clip_caption_style", clipId, (item) => {
    if (item.mediaKind !== "caption") {
      throw new TimelineKernelError("clip payload is not a caption");
    }
    return { ...item, captionFontFamily: fontFamily, captionFontSizePx: fontSizePx };
  });
}

function anchorParentOf(draft: import("./draft-types").DraftModel, clipId: string): string | null {
  for (const track of draft.tracks) {
    for (const item of track.items) {
      if (item.id === clipId) return item.anchor?.clipId ?? null;
    }
  }
  return null;
}

function validateAnchorTarget(
  draft: import("./draft-types").DraftModel,
  clipId: string,
  parentClipId: string | null,
): void {
  if (parentClipId === clipId) throw new TimelineKernelError("clip cannot anchor to itself");
  if (parentClipId === null) return;
  if (findClipById(draft, parentClipId) === undefined) {
    throw new TimelineKernelError("anchor target clip does not exist");
  }
  let current: string | null = parentClipId;
  let depth = 1;
  const seen = new Set<string>([clipId]);
  while (current !== null) {
    if (seen.has(current)) throw new TimelineKernelError("anchor cycle detected");
    seen.add(current);
    if (depth > 4) throw new TimelineKernelError("anchor chain depth exceeded");
    current = anchorParentOf(draft, current);
    depth += 1;
  }
}

function applyAnchor(
  item: DraftItem,
  parentClipId: string | null,
  sourcePtsFlicks: number,
): DraftItem {
  const updated: DraftItem = { ...item };
  if (parentClipId === null) trimAnchor(updated);
  else updated.anchor = { clipId: parentClipId, sourcePtsFlicks: Math.round(sourcePtsFlicks) };
  return updated;
}

export function setClipAnchorOp(
  state: KernelState,
  clipId: string,
  parentClipId: string | null,
  sourcePtsFlicks: number,
): void {
  if (!Number.isFinite(sourcePtsFlicks) || sourcePtsFlicks < 0) {
    throw new TimelineKernelError("invalid source_pts_flicks");
  }
  mutateState(state, "set_clip_anchor", (draft) => {
    const location = findClipLocation(draft, clipId);
    if (location.item.kind !== "clip") throw new TimelineKernelError("expected clip");
    if (location.track.kind === "main") {
      throw new TimelineKernelError("main track clips cannot carry a content anchor");
    }
    validateAnchorTarget(draft, clipId, parentClipId);
    requireUnlocked(location.track);
    const updated = applyAnchor(location.item, parentClipId, sourcePtsFlicks);
    draft.tracks = draft.tracks.map((track) =>
      track.trackId === location.track.trackId
        ? {
            ...track,
            items: track.items.map((item) => (item.id === clipId ? updated : item)),
          }
        : track,
    );
  });
}

export function reconcileAnchorsOp(state: KernelState, policyCode: number): void {
  mutateState(state, "reconcile_anchors", () => undefined, policyCode);
}
