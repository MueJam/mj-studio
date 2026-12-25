import { TimelineKernelError } from "../kernel-types";
import type { DraftItem } from "./draft-types";
import {
  type KernelState,
  mutateState,
  repackMain,
  requireTrack,
  requireUnlocked,
  shiftedPayload,
  splitPointPayload,
  trimAnchor,
} from "./kernel-state";

export function rippleDeleteOp(
  state: KernelState,
  trackId: string,
  itemId: string,
  policyCode: number,
): void {
  mutateState(
    state,
    "ripple_delete",
    (draft) => {
      const track = requireTrack(draft, trackId);
      if (track.kind !== "main") throw new TimelineKernelError("ripple requires Main track");
      requireUnlocked(track);
      if (!track.items.some((item) => item.id === itemId)) {
        throw new TimelineKernelError("item not found");
      }
      track.items = track.items.filter((item) => item.id !== itemId);
      repackMain(track);
    },
    policyCode,
  );
}

export function rippleMoveOp(
  state: KernelState,
  trackId: string,
  itemId: string,
  targetIndex: number,
  policyCode: number,
): void {
  mutateState(
    state,
    "ripple_move",
    (draft) => {
      const track = requireTrack(draft, trackId);
      if (track.kind !== "main") throw new TimelineKernelError("ripple requires Main track");
      requireUnlocked(track);
      const index = track.items.findIndex((item) => item.id === itemId);
      if (index < 0) throw new TimelineKernelError("item not found");
      const items = [...track.items];
      const [moved] = items.splice(index, 1);
      if (moved === undefined) return;
      const clamped = Math.min(Math.max(0, Math.trunc(targetIndex)), items.length);
      items.splice(clamped, 0, moved);
      track.items = repackMain({ ...track, items }).items;
    },
    policyCode,
  );
}

export function rippleTrimOp(
  state: KernelState,
  trackId: string,
  itemId: string,
  newDurationFlicks: number,
  newSourceInFlicks: number,
  policyCode: number,
): void {
  mutateState(
    state,
    "ripple_trim",
    (draft) => {
      const track = requireTrack(draft, trackId);
      if (track.kind !== "main") throw new TimelineKernelError("ripple requires Main track");
      requireUnlocked(track);
      if (!Number.isFinite(newDurationFlicks) || newDurationFlicks < 1) {
        throw new TimelineKernelError("duration must be positive");
      }
      if (!track.items.some((item) => item.id === itemId)) {
        throw new TimelineKernelError("item not found");
      }
      track.items = track.items.map((item) => {
        if (item.id !== itemId) return item;
        const updated: DraftItem = { ...item, durationFlicks: Math.round(newDurationFlicks) };
        if (!Number.isNaN(newSourceInFlicks)) {
          shiftedPayload(updated, Math.max(0, Math.round(newSourceInFlicks)));
        }
        return updated;
      });
      repackMain(track);
    },
    policyCode,
  );
}

export function rippleSplitOp(
  state: KernelState,
  trackId: string,
  itemId: string,
  splitAtFlicks: number,
  rightItemId: string,
  policyCode: number,
): void {
  mutateState(
    state,
    "ripple_split",
    (draft) => {
      const track = requireTrack(draft, trackId);
      if (track.kind !== "main") throw new TimelineKernelError("ripple requires Main track");
      requireUnlocked(track);
      const index = track.items.findIndex((item) => item.id === itemId);
      const item = track.items[index];
      if (item === undefined) throw new TimelineKernelError("item not found");
      const end = item.startFlicks + item.durationFlicks;
      if (splitAtFlicks <= item.startFlicks || splitAtFlicks >= end) {
        throw new TimelineKernelError("split point must lie strictly inside the clip");
      }
      const delta = splitAtFlicks - item.startFlicks;
      const { left, right: rightPayload } = splitPointPayload(item, delta);
      const right: DraftItem = {
        ...rightPayload,
        id: rightItemId,
        startFlicks: splitAtFlicks,
        durationFlicks: end - splitAtFlicks,
      };
      trimAnchor(right);
      left.durationFlicks = delta;
      track.items.splice(index, 1, left, right);
      repackMain(track);
    },
    policyCode,
  );
}

export function replaceClipWithGapOp(
  state: KernelState,
  trackId: string,
  clipId: string,
  gapId: string,
  policyCode: number,
): void {
  mutateState(
    state,
    "replace_clip_with_gap",
    (draft) => {
      const track = requireTrack(draft, trackId);
      if (track.kind !== "main") throw new TimelineKernelError("gap requires Main track");
      requireUnlocked(track);
      const index = track.items.findIndex((item) => item.id === clipId);
      const item = track.items[index];
      if (item === undefined || item.kind !== "clip") {
        throw new TimelineKernelError("clip not found");
      }
      const gap: DraftItem = {
        id: gapId,
        kind: "gap",
        label: "Gap",
        startFlicks: item.startFlicks,
        durationFlicks: item.durationFlicks,
      };
      track.items.splice(index, 1, gap);
      repackMain(track);
    },
    policyCode,
  );
}
