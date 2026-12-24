import type { StudioMediaBinItem } from "../../viewport/types";
import {
  type AudioClipInsertSpec,
  type CaptionClipInsertSpec,
  type InsertBatchOp,
  type ReplaceTrackUpdate,
  TimelineKernelError,
  type VideoClipInsertSpec,
} from "../kernel-types";
import { materializeClipItem } from "../materialize";
import { createIdentityTransform } from "../types";
import { cloneItem, type DraftItem, type DraftModel, type DraftTrack } from "./draft-types";
import {
  insertDraftItem,
  type KernelState,
  mutateState,
  requireTrack,
  requireUnlocked,
} from "./kernel-state";

const TRACK_KINDS: readonly DraftTrack["kind"][] = ["main", "overlay", "audio", "caption"];

export function setTrackStateOp(
  state: KernelState,
  trackId: string,
  muted: boolean | undefined,
  locked: boolean | undefined,
  hidden: boolean | undefined,
): void {
  mutateState(state, "set_track_state", (draft) => {
    const track = requireTrack(draft, trackId);
    track.muted = muted ?? track.muted ?? false;
    track.locked = locked ?? track.locked ?? false;
    track.hidden = hidden ?? track.hidden ?? false;
  });
}

export function addTrackOp(
  state: KernelState,
  trackId: string,
  kindCode: number,
  name: string,
): void {
  mutateState(state, "add_track", (draft) => {
    const kind = TRACK_KINDS[kindCode];
    if (kind === undefined) throw new TimelineKernelError("unknown track kind code");
    if (draft.tracks.some((track) => track.trackId === trackId)) {
      throw new TimelineKernelError("duplicate track id in timeline");
    }
    if (kind === "main" && draft.tracks.some((track) => track.kind === "main")) {
      throw new TimelineKernelError("timeline allows at most one main track");
    }
    if (name.trim().length === 0 || trackId.trim().length === 0) {
      throw new TimelineKernelError("invalid track name or id");
    }
    draft.tracks.push({
      trackId,
      kind,
      label: name,
      items: [],
      muted: false,
      locked: false,
      hidden: false,
    });
  });
}

function assertNoDanglingAnchors(
  tracks: readonly DraftTrack[],
  removedIds: ReadonlySet<string>,
): void {
  for (const other of tracks) {
    for (const item of other.items) {
      if (item.anchor !== undefined && removedIds.has(item.anchor.clipId)) {
        throw new TimelineKernelError("dangling anchor target");
      }
    }
  }
}

export function removeTrackOp(state: KernelState, trackId: string): void {
  mutateState(state, "remove_track", (draft) => {
    const track = requireTrack(draft, trackId);
    if (track.kind === "main") throw new TimelineKernelError("cannot remove the Main track");
    requireUnlocked(track);
    const removedIds = new Set(track.items.map((item) => item.id));
    assertNoDanglingAnchors(draft.tracks, removedIds);
    draft.tracks = draft.tracks.filter((candidate) => candidate.trackId !== trackId);
  });
}

export function insertVideoClipOp(state: KernelState, spec: VideoClipInsertSpec): void {
  mutateState(state, "insert_video_clip", (draft) => {
    const colorSpace =
      spec.colorSpaceCode === 1 ? "bt2020_pq" : spec.colorSpaceCode === 2 ? "bt2020_hlg" : "rec709";
    const item: DraftItem = {
      id: spec.clipId,
      kind: "clip",
      label: spec.clipId,
      startFlicks: spec.startFlicks,
      durationFlicks: spec.durationFlicks,
      mediaKind: "video",
      assetId: spec.assetSha256,
      masterWidthPx: spec.masterWidthPx,
      masterHeightPx: spec.masterHeightPx,
      sourceInFlicks: spec.sourceInFlicks,
      speedMultiplier: spec.speed,
      gainLinear: 1,
      audioMuted: false,
      hasEmbeddedAudio: true,
      colorSpace,
      transform: createIdentityTransform("contain"),
    };
    insertDraftItem(draft, spec.trackId, item);
  });
}

export function insertAudioClipOp(state: KernelState, spec: AudioClipInsertSpec): void {
  mutateState(state, "insert_audio_clip", (draft) => {
    const role = spec.roleCode === 0 ? "voice" : spec.roleCode === 1 ? "music" : "other";
    const item: DraftItem = {
      id: spec.clipId,
      kind: "clip",
      label: spec.clipId,
      startFlicks: spec.startFlicks,
      durationFlicks: spec.durationFlicks,
      mediaKind: "audio",
      assetId: spec.assetSha256,
      sampleRateHz: spec.sampleRateHz,
      sourceInFlicks: spec.sourceInFlicks,
      speedMultiplier: spec.speed,
      gainLinear: spec.gainLinear,
      audioRole: role,
      hasEmbeddedAudio: true,
      transform: createIdentityTransform("native"),
    };
    insertDraftItem(draft, spec.trackId, item);
  });
}

export function insertCaptionClipOp(state: KernelState, spec: CaptionClipInsertSpec): void {
  mutateState(state, "insert_caption_clip", (draft) => {
    const item: DraftItem = {
      id: spec.clipId,
      kind: "clip",
      label: spec.text,
      startFlicks: spec.startFlicks,
      durationFlicks: spec.durationFlicks,
      mediaKind: "caption",
      captionText: spec.text,
      captionFontFamily: spec.fontFamily,
      captionFontSizePx: spec.fontSizePx,
      hasEmbeddedAudio: false,
      transform: createIdentityTransform("native"),
      ...(spec.anchorParentId === null
        ? {}
        : {
            anchor: {
              clipId: spec.anchorParentId,
              sourcePtsFlicks: spec.anchorSourcePtsFlicks,
            },
          }),
    };
    insertDraftItem(draft, spec.trackId, item);
  });
}

export function insertGapOp(
  state: KernelState,
  trackId: string,
  gapId: string,
  startFlicks: number,
  durationFlicks: number,
): void {
  mutateState(state, "insert_gap", (draft) => {
    const item: DraftItem = {
      id: gapId,
      kind: "gap",
      label: "Gap",
      startFlicks,
      durationFlicks,
    };
    insertDraftItem(draft, trackId, item);
  });
}

function assertMainContiguous(items: readonly DraftItem[]): void {
  let cursor = 0;
  for (const item of items) {
    if (item.startFlicks !== cursor) {
      throw new TimelineKernelError("main track items must be contiguous from 0");
    }
    if (item.durationFlicks < 1) throw new TimelineKernelError("duration must be positive");
    cursor += item.durationFlicks;
  }
}

function assertUniqueDraftIds(model: DraftModel): void {
  const seen = new Set<string>();
  for (const track of model.tracks) {
    for (const item of track.items) {
      if (seen.has(item.id))
        throw new TimelineKernelError("duplicate clip or gap id across timeline");
      seen.add(item.id);
    }
  }
}

export function replaceTracksBatchOp(
  state: KernelState,
  updates: readonly ReplaceTrackUpdate[],
  binItems: readonly StudioMediaBinItem[],
): void {
  mutateState(state, "replace_tracks_batch", (draft) => {
    const seenTracks = new Set<string>();
    for (const update of updates) {
      if (seenTracks.has(update.trackId)) {
        throw new TimelineKernelError("duplicate track id in batch");
      }
      seenTracks.add(update.trackId);
      const track = requireTrack(draft, update.trackId);
      requireUnlocked(track);
      const items: DraftItem[] = update.items.map((item) => {
        if (item.kind === "gap") {
          if (track.kind !== "main") {
            throw new TimelineKernelError("explicit gap items are not allowed on this track");
          }
          return cloneItem(item);
        }
        return materializeClipItem(
          item,
          { trackId: track.trackId, kind: track.kind, label: track.label, items: [] },
          binItems,
        ) as unknown as DraftItem;
      });
      if (track.kind === "main") assertMainContiguous(items);
      draft.tracks = draft.tracks.map((candidate) =>
        candidate.trackId === update.trackId ? { ...candidate, items } : candidate,
      );
    }
    assertUniqueDraftIds(draft);
  });
}

export function insertClipsBatchOp(
  state: KernelState,
  ops: readonly InsertBatchOp[],
  binItems: readonly StudioMediaBinItem[],
): void {
  mutateState(
    state,
    "apply_command_cbor",
    (draft) => {
      for (const op of ops) {
        if (op.op === "insert_gap") {
          insertDraftItem(draft, op.trackId, op.item as unknown as DraftItem);
          continue;
        }
        const track = requireTrack(draft, op.trackId);
        const normalized = materializeClipItem(
          op.item,
          { ...track, kind: op.trackKind },
          binItems,
        ) as unknown as DraftItem;
        insertDraftItem(draft, op.trackId, normalized);
      }
    },
    0,
  );
}
