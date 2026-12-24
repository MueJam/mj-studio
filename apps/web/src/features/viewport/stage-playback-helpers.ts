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

function trackLayerRank(kind: TimelineTrackView["kind"]): number {
  if (kind === "main") return 0;
  if (kind === "overlay") return 1;
  return 2;
}

export function toPlaybackDescriptors(
  model: TimelineViewModel,
  flicks: number,
  widthPx: number,
  heightPx: number,
  options: { readonly includeCaptions?: boolean } = {},
): readonly PlaybackClipDescriptor[] {
  return [...selectActiveVisualClips(model, flicks)]
    .filter(({ item }) => options.includeCaptions === true || item.mediaKind !== "caption")
    .sort((a, b) => trackLayerRank(a.track.kind) - trackLayerRank(b.track.kind))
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

/** Renders a caption or slate fallback into a 2D canvas for WebGPU texture upload or 2D fallback. */
export function renderClipToScratchCanvas(
  canvas: HTMLCanvasElement,
  item: TimelineItemView,
  label: string,
): void {
  const ctx = canvas.getContext("2d");
  if (ctx === null) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (item.mediaKind === "caption") {
    const sizePx = Math.round(item.captionFontSizePx ?? 36);
    ctx.font = `600 ${sizePx}px ${item.captionFontFamily ?? "system-ui"}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f6f0e6";
    ctx.fillText(item.captionText ?? label, w * 0.5, h * 0.5);
    return;
  }
  const palette =
    item.mediaKind === "image"
      ? ["#2b2350", "#151428", "#0c0d18"]
      : ["#1d3348", "#111d2c", "#090e15"];
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, palette[0] ?? "#1d3348");
  base.addColorStop(0.55, palette[1] ?? "#111d2c");
  base.addColorStop(1, palette[2] ?? "#090e15");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const shortSidePx = Math.min(w, h);
  const titlePx = Math.max(20, Math.round(shortSidePx * 0.046));
  const subPx = Math.max(11, Math.round(shortSidePx * 0.0165));
  const padPx = Math.max(16, Math.round(shortSidePx * 0.032));
  const maxTextW = Math.max(80, w - padPx * 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#f5f8fb";
  ctx.font = `650 ${titlePx}px "Instrument Sans Variable", system-ui, sans-serif`;
  ctx.fillText(label, padPx, h - padPx - subPx * 1.75, maxTextW);
  ctx.fillStyle = "rgba(214, 228, 240, 0.72)";
  ctx.font = `500 ${subPx}px "Instrument Sans Variable", system-ui, sans-serif`;
  ctx.fillText("Import media and drag it here to preview frames", padPx, h - padPx, maxTextW);
}
