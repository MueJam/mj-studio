import { isWsolaAudibleSpeed, type PlaybackClipDescriptor } from "@muejam/media-engine/playback";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "../timeline/types";
import { createIdentityTransform } from "../timeline/types";

export interface ActiveAudioClipSpec {
  readonly clipId: string;
  readonly trackId: string;
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly sourceInFlicks: number;
  readonly speedMultiplier: number;
  readonly gainLinear: number;
  readonly audioRole: "voice" | "music" | "other";
  readonly audible: boolean;
}

function isActiveAtFlicks(item: TimelineItemView, flicks: number): boolean {
  return (
    item.kind === "clip" &&
    flicks >= item.startFlicks &&
    flicks < item.startFlicks + item.durationFlicks
  );
}

/** Filters hidden tracks (`T-038` -> `T-039` Guard #4) and returns active visual clips at `flicks`. */
export function selectActiveVisualClips(
  model: TimelineViewModel,
  flicks: number,
): readonly { readonly track: TimelineTrackView; readonly item: TimelineItemView }[] {
  return model.tracks
    .filter((track) => track.hidden !== true && track.kind !== "audio")
    .flatMap((track) =>
      track.items
        .filter((item) => item.mediaKind !== "audio" && isActiveAtFlicks(item, flicks))
        .map((item) => ({ track, item })),
    );
}

function hasAudioSource(track: TimelineTrackView, item: TimelineItemView): boolean {
  if (item.mediaKind === "audio" || track.kind === "audio") return true;
  return item.mediaKind === "video" && item.hasEmbeddedAudio !== false;
}

function toAudioClipSpec(
  track: TimelineTrackView,
  item: TimelineItemView,
): ActiveAudioClipSpec | null {
  if (!hasAudioSource(track, item)) return null;
  const speed = item.speedMultiplier ?? 1;
  const muted = track.muted === true || item.audioMuted === true;
  const rawGain = item.gainLinear ?? 1;
  const defaultRole = item.mediaKind === "audio" || track.kind === "audio" ? "music" : "voice";
  return {
    clipId: item.id,
    trackId: track.trackId,
    startFlicks: item.startFlicks,
    durationFlicks: item.durationFlicks,
    sourceInFlicks: item.sourceInFlicks ?? 0,
    speedMultiplier: speed,
    gainLinear: muted ? 0 : rawGain,
    audioRole: item.audioRole ?? defaultRole,
    audible: !muted && rawGain > 0 && isWsolaAudibleSpeed(speed),
  };
}

/** Evaluates audio audibility honoring track mute, clip audioMuted, and WSOLA `[0.125..16.0]`. */
export function selectActiveAudioClips(
  model: TimelineViewModel,
  flicks: number,
): readonly ActiveAudioClipSpec[] {
  return model.tracks.flatMap((track) =>
    track.items
      .filter((item) => isActiveAtFlicks(item, flicks))
      .map((item) => toAudioClipSpec(track, item))
      .filter((spec): spec is ActiveAudioClipSpec => spec !== null),
  );
}

function resolveColorSpace(space: TimelineItemView["colorSpace"]): "sdr" | "pq" | "hlg" {
  if (space === "bt2020_pq") return "pq";
  if (space === "bt2020_hlg") return "hlg";
  return "sdr";
}

export function toPlaybackDescriptors(
  model: TimelineViewModel,
  flicks: number,
  widthPx: number,
  heightPx: number,
): readonly PlaybackClipDescriptor[] {
  return selectActiveVisualClips(model, flicks)
    .filter(({ item }) => item.mediaKind !== "caption")
    .map(({ item }) => {
      const transform = item.transform ?? createIdentityTransform("contain");
      return {
        clipId: item.id,
        timelineStartFlicks: item.startFlicks,
        timelineDurationFlicks: item.durationFlicks,
        sourceInFlicks: item.sourceInFlicks ?? 0,
        speedMultiplier: item.speedMultiplier ?? 1,
        layerInput: {
          layerId: item.id,
          opacity: transform.opacityNorm,
          visible: true,
          transform: {
            masterWidthPx: item.masterWidthPx ?? widthPx,
            masterHeightPx: item.masterHeightPx ?? heightPx,
            positionXNorm: transform.positionNorm.xNorm,
            positionYNorm: transform.positionNorm.yNorm,
            anchorXNorm: transform.anchorNorm.xNorm,
            anchorYNorm: transform.anchorNorm.yNorm,
            scaleX: transform.scale.x,
            scaleY: transform.scale.y,
            rotationRad: transform.rotationRad,
            fitMode: transform.fitMode,
          },
          color: { transfer: resolveColorSpace(item.colorSpace) },
        },
      };
    });
}
