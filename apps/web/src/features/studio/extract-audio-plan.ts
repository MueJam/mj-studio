import { CborWriter } from "../timeline/cbor-codec";
import { writeClipValue } from "../timeline/cbor-snapshot-write";
import { materializeClipItem } from "../timeline/materialize";
import { overlapsOtherClip } from "../timeline/timeline-overlap";
import { findClipLocation, uniqueTimelineId, uniqueTrackId } from "../timeline/timeline-queries";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";

export interface ExtractAudioPlan {
  readonly sourceTrackId: string;
  readonly sourceClipId: string;
  readonly mutedSourceVideo: TimelineItemView;
  readonly targetTrackId: string;
  readonly createTrack: boolean;
  readonly targetTrackLabel: string;
  readonly extractedClip: TimelineItemView;
  readonly opsCbor: Uint8Array;
}

export function canExtractAudioFromClip(model: TimelineViewModel, clipId: string | null): boolean {
  if (clipId === null) return false;
  const loc = findClipLocation(model, clipId);
  if (loc === null || loc.item.kind !== "clip") return false;
  if (loc.track.locked === true) return false;
  if (loc.item.mediaKind !== "video") return false;
  if (loc.item.hasEmbeddedAudio === false || loc.item.audioMuted === true) return false;
  return true;
}

function chooseTargetAudioTrack(
  model: TimelineViewModel,
  startFlicks: number,
  durationFlicks: number,
): { readonly trackId: string; readonly createTrack: boolean; readonly label: string } {
  for (const track of model.tracks) {
    if (track.kind !== "audio" || track.locked === true) continue;
    if (!overlapsOtherClip(track, startFlicks, durationFlicks)) {
      return { trackId: track.trackId, createTrack: false, label: track.label };
    }
  }
  const trackId = uniqueTrackId(model, "audio");
  return { trackId, createTrack: true, label: "Audio" };
}

function buildAudioClipFromVideo(video: TimelineItemView, extractedId: string): TimelineItemView {
  return {
    id: extractedId,
    kind: "clip",
    label: `${video.label} (Audio)`,
    startFlicks: video.startFlicks,
    durationFlicks: video.durationFlicks,
    mediaKind: "audio",
    ...(video.assetId !== undefined ? { assetId: video.assetId } : {}),
    ...(video.sourceId !== undefined ? { sourceId: video.sourceId } : {}),
    sourceInFlicks: video.sourceInFlicks ?? 0,
    speedMultiplier: video.speedMultiplier ?? 1,
    gainLinear: video.gainLinear ?? 1,
    audioMuted: false,
    sampleRateHz: video.sampleRateHz ?? 48_000,
    audioRole: "voice",
    ...(video.peaks !== undefined && video.peaks.length > 0 ? { peaks: video.peaks } : {}),
  };
}

/**
 * Pure planner compiling atomic `[add_track?, update_clip(sound removed), insert_clip(audio)]`
 * into `T-038` `apply_command_cbor` bytes — zero Rust/WASM changes, single `O(1)` undo step.
 */
export function planExtractAudioFromVideo(
  model: TimelineViewModel,
  videoClipId: string,
  binItems: readonly StudioMediaBinItem[] = [],
): ExtractAudioPlan | null {
  if (!canExtractAudioFromClip(model, videoClipId)) return null;
  const loc = findClipLocation(model, videoClipId);
  if (loc === null) return null;

  const target = chooseTargetAudioTrack(model, loc.item.startFlicks, loc.item.durationFlicks);
  const mutedSourceVideo: TimelineItemView = {
    ...loc.item,
    hasEmbeddedAudio: false,
    audioMuted: true,
    gainLinear: 0,
  };
  const extractedId = uniqueTimelineId(model, `${loc.item.id}-audio`);
  const extractedClip = buildAudioClipFromVideo(loc.item, extractedId);

  const materializedVideo = materializeClipItem(mutedSourceVideo, loc.track, binItems);
  const targetTrackShell: TimelineTrackView = {
    trackId: target.trackId,
    kind: "audio",
    label: target.label,
    items: [],
  };
  const materializedAudio = materializeClipItem(extractedClip, targetTrackShell, binItems);

  const writer = new CborWriter();
  writer.arrayHeader(target.createTrack ? 3 : 2);
  if (target.createTrack) {
    writer.map([
      ["op", () => writer.text("add_track")],
      ["kind", () => writer.text("audio")],
      ["name", () => writer.text(target.label)],
      ["track_id", () => writer.text(target.trackId)],
    ]);
  }
  writer.map([
    ["op", () => writer.text("update_clip")],
    ["clip", () => writeClipValue(writer, materializedVideo)],
    ["track_id", () => writer.text(loc.track.trackId)],
  ]);
  writer.map([
    ["op", () => writer.text("insert_clip")],
    ["clip", () => writeClipValue(writer, materializedAudio)],
    ["track_id", () => writer.text(target.trackId)],
  ]);

  return {
    sourceTrackId: loc.track.trackId,
    sourceClipId: loc.item.id,
    mutedSourceVideo,
    targetTrackId: target.trackId,
    createTrack: target.createTrack,
    targetTrackLabel: target.label,
    extractedClip,
    opsCbor: writer.toBytes(),
  };
}
