import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import type {
  TimelineItemView,
  TimelineTransformView,
} from "../../../studio-runtime/timeline/types";
import { extractLayersAndItems, flicksToSeconds, sanitizeId } from "./legacy-blocks-codec";
import type { ClipMediaRef, LegacyTimelineItem, LegacyTimelineLayer } from "./legacy-blocks-types";

const DEFAULT_WIDTH_PX = 1920;
const DEFAULT_HEIGHT_PX = 1080;

function indexPreviousItems(
  prev: Readonly<Record<string, unknown>>,
): Map<string, LegacyTimelineItem> {
  const out = new Map<string, LegacyTimelineItem>();
  for (const layer of extractLayersAndItems(prev).layers) {
    for (const clip of layer.clips) {
      out.set(clip.id, clip);
      out.set(sanitizeId(clip.id, clip.id), clip);
    }
  }
  return out;
}

function resolveLegacyType(
  item: TimelineItemView,
  prev: LegacyTimelineItem | undefined,
): LegacyTimelineItem["type"] {
  if (prev?.type !== undefined) return prev.type;
  if (item.mediaKind === "caption") return "subtitle";
  if (item.mediaKind === "audio") {
    if (item.audioRole === "voice") return "voice";
    return item.audioRole === "music" ? "music" : "audio";
  }
  return item.mediaKind === "image" ? "image" : "video";
}

function encodeTransformFields(
  t: TimelineTransformView | undefined,
  prev: LegacyTimelineItem | undefined,
) {
  if (t === undefined) return {};
  return {
    opacity: t.opacityNorm,
    fit: t.fitMode,
    transform: {
      ...(prev?.transform ?? {}),
      x: Number(((t.positionNorm.xNorm - 0.5) * 100).toFixed(4)),
      y: Number(((t.positionNorm.yNorm - 0.5) * 100).toFixed(4)),
      scale: t.scale.x,
      rotation: Number(((t.rotationRad * 180) / Math.PI).toFixed(4)),
      fit: t.fitMode,
    },
  };
}

function encodeTextStyleFields(item: TimelineItemView, prev: LegacyTimelineItem | undefined) {
  if (item.mediaKind !== "caption") return {};
  if (item.captionFontFamily === undefined && item.captionFontSizePx === undefined) return {};
  return {
    textStyle: {
      ...(prev?.textStyle ?? {}),
      ...(item.captionFontFamily !== undefined ? { fontFamily: item.captionFontFamily } : {}),
      ...(item.captionFontSizePx !== undefined ? { fontSize: item.captionFontSizePx } : {}),
    },
  };
}

function encodeMediaAndStorageFields(
  prev: LegacyTimelineItem | undefined,
  mediaRef: ClipMediaRef | undefined,
) {
  const url = mediaRef?.url ?? prev?.url;
  const audioUrl = mediaRef?.audioUrl ?? prev?.audioUrl;
  return {
    ...(url !== undefined ? { url } : {}),
    ...(audioUrl !== undefined ? { audioUrl } : {}),
    ...(mediaRef?.localMediaId !== undefined ? { localMediaId: mediaRef.localMediaId } : {}),
    ...(mediaRef !== undefined ? { storageMode: mediaRef.storageMode } : {}),
    ...(mediaRef?.uploadStatus !== undefined ? { uploadStatus: mediaRef.uploadStatus } : {}),
  };
}

function encodeTimingAndAudioFields(item: TimelineItemView) {
  return {
    ...(item.sourceInFlicks !== undefined
      ? { mediaStartOffset: flicksToSeconds(item.sourceInFlicks) }
      : {}),
    ...(item.speedMultiplier !== undefined ? { playbackRate: item.speedMultiplier } : {}),
    ...(item.gainLinear !== undefined ? { volume: item.gainLinear } : {}),
    ...(item.audioMuted !== undefined ? { isMuted: item.audioMuted } : {}),
  };
}

function encodeItem(
  item: TimelineItemView,
  prev: LegacyTimelineItem | undefined,
  mediaRef: ClipMediaRef | undefined,
): LegacyTimelineItem {
  const fallbackContent = mediaRef?.url ?? prev?.url ?? mediaRef?.audioUrl ?? prev?.audioUrl ?? "";
  return {
    ...(prev ?? {}),
    id: prev?.id ?? item.id,
    name: item.label,
    type: resolveLegacyType(item, prev),
    start: flicksToSeconds(item.startFlicks),
    duration: flicksToSeconds(item.durationFlicks),
    content: item.captionText ?? prev?.content ?? fallbackContent,
    ...encodeMediaAndStorageFields(prev, mediaRef),
    ...encodeTimingAndAudioFields(item),
    ...encodeTransformFields(item.transform, prev),
    ...encodeTextStyleFields(item, prev),
  };
}

/**
 * Encodes a `StudioProjectDocument` back into lossless legacy `blocks_json`
 * preserving unknown production fields (`animation`, `transition`, `motionGraphics`, `metadata`).
 */
export function encodeLegacyBlocksJson(
  doc: StudioProjectDocument,
  prevBlocksJson: Readonly<Record<string, unknown>> = {},
  clipMediaRefs: Readonly<Record<string, ClipMediaRef>> = {},
): Record<string, unknown> {
  const prevById = indexPreviousItems(prevBlocksJson);
  const layers: LegacyTimelineLayer[] = doc.timeline.tracks.map((track, idx) => ({
    id: track.trackId,
    type: track.kind === "audio" ? "audio" : track.kind === "caption" ? "text" : "visual",
    order: idx,
    name: track.label,
    isLocked: track.locked === true,
    isVisible: track.hidden !== true,
    isMuted: track.muted === true,
    clips: track.items
      .filter((item) => item.kind === "clip")
      .map((item) => encodeItem(item, prevById.get(item.id), clipMediaRefs[item.id])),
  }));
  return {
    ...prevBlocksJson,
    version: 2,
    width: doc.timeline.widthPx ?? DEFAULT_WIDTH_PX,
    height: doc.timeline.heightPx ?? DEFAULT_HEIGHT_PX,
    fps: Math.max(1, Math.round(doc.timeline.fpsNum / Math.max(1, doc.timeline.fpsDen))),
    layers,
    timelineItems: layers.flatMap((layer) => layer.clips),
  };
}
