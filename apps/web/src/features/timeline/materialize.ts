import type { StudioMediaBinItem } from "../viewport/types";
import {
  createIdentityTransform,
  type TimelineAnchorView,
  type TimelineAudioRole,
  type TimelineColorSpace,
  type TimelineFitMode,
  type TimelineItemView,
  type TimelineMediaKind,
  type TimelineTrackView,
  type TimelineTransformView,
  type TimelineViewModel,
} from "./types";

const MAX_ID_LEN = 128;

function coalesce<T>(value: T | undefined, fallback: T): T {
  return value === undefined ? fallback : value;
}

export function fallbackAssetId(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let index = 0; index < seed.length; index += 1) {
    const code = seed.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + index), 0x85ebca6b) >>> 0;
  }
  let out = "";
  for (let index = 0; index < 8; index += 1) {
    h1 = Math.imul(h1 ^ (h2 >>> (index % 13)), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (h1 >>> (index % 7)), 0x85ebca6b) >>> 0;
    out += h1.toString(16).padStart(8, "0");
    out += h2.toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

export function safeIdentifier(value: string, fallback: string): string {
  const clean = value.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, MAX_ID_LEN);
  return clean.length > 0 ? clean : fallback;
}

function mediaKindFromBin(kind: StudioMediaBinItem["kind"]): TimelineMediaKind {
  if (kind === "caption") return "caption";
  if (kind === "audio") return "audio";
  if (kind === "image") return "image";
  return "video";
}

function mediaKindFromTrack(kind: TimelineTrackView["kind"]): TimelineMediaKind {
  if (kind === "audio") return "audio";
  if (kind === "caption") return "caption";
  if (kind === "overlay") return "image";
  return "video";
}

function deriveMediaKind(
  item: TimelineItemView,
  track: TimelineTrackView,
  binItem: StudioMediaBinItem | undefined,
): TimelineMediaKind {
  return coalesce(
    item.mediaKind,
    binItem === undefined ? mediaKindFromTrack(track.kind) : mediaKindFromBin(binItem.kind),
  );
}

function defaultFitMode(
  mediaKind: TimelineMediaKind,
  binItem: StudioMediaBinItem | undefined,
): TimelineFitMode {
  if (mediaKind === "caption") return "native";
  return binItem?.fitMode ?? "contain";
}

function clipBase(
  item: TimelineItemView,
  track: TimelineTrackView,
  binItem: StudioMediaBinItem | undefined,
): TimelineItemView {
  const mediaKind = deriveMediaKind(item, track, binItem);
  const sourceId = item.sourceId ?? binItem?.id;
  const transform: TimelineTransformView =
    item.transform ?? createIdentityTransform(defaultFitMode(mediaKind, binItem));
  const anchor: TimelineAnchorView | undefined = track.kind === "main" ? undefined : item.anchor;
  return {
    ...item,
    id: safeIdentifier(item.id, "clip"),
    label: item.label.trim().slice(0, 120) || item.id,
    ...(sourceId === undefined ? {} : { sourceId: safeIdentifier(sourceId, "media") }),
    mediaKind,
    assetId: coalesce(
      coalesce(item.assetId, binItem?.assetId),
      fallbackAssetId(sourceId ?? item.id),
    ),
    sourceInFlicks: coalesce(item.sourceInFlicks, 0),
    gainLinear: coalesce(item.gainLinear, 1),
    audioMuted: coalesce(item.audioMuted, false),
    colorSpace: coalesce(item.colorSpace, "rec709") as TimelineColorSpace,
    transform,
    ...(anchor === undefined ? {} : { anchor }),
  };
}

function captionFields(
  item: TimelineItemView,
  binItem: StudioMediaBinItem | undefined,
): Partial<TimelineItemView> {
  return {
    captionText: coalesce(item.captionText, item.label),
    captionFontFamily: coalesce(item.captionFontFamily, "Inter"),
    captionFontSizePx: coalesce(item.captionFontSizePx, 48),
    hasEmbeddedAudio: false,
    speedMultiplier: coalesce(item.speedMultiplier, binItem?.speedMultiplier ?? 1),
  };
}

function audioFields(
  item: TimelineItemView,
  binItem: StudioMediaBinItem | undefined,
): Partial<TimelineItemView> {
  return {
    speedMultiplier: coalesce(item.speedMultiplier, binItem?.speedMultiplier ?? 1),
    sampleRateHz: coalesce(item.sampleRateHz, 48_000),
    audioRole: coalesce(item.audioRole, "other") as TimelineAudioRole,
    hasEmbeddedAudio: true,
  };
}

function videoFields(
  item: TimelineItemView,
  binItem: StudioMediaBinItem | undefined,
): Partial<TimelineItemView> {
  return {
    speedMultiplier: coalesce(item.speedMultiplier, binItem?.speedMultiplier ?? 1),
    masterWidthPx: coalesce(coalesce(item.masterWidthPx, binItem?.widthPx), 1920),
    masterHeightPx: coalesce(coalesce(item.masterHeightPx, binItem?.heightPx), 1080),
    hasEmbeddedAudio: coalesce(coalesce(item.hasEmbeddedAudio, binItem?.hasAudio), true),
  };
}

function imageFields(
  item: TimelineItemView,
  binItem: StudioMediaBinItem | undefined,
): Partial<TimelineItemView> {
  return {
    speedMultiplier: 1,
    masterWidthPx: coalesce(coalesce(item.masterWidthPx, binItem?.widthPx), 1920),
    masterHeightPx: coalesce(coalesce(item.masterHeightPx, binItem?.heightPx), 1080),
    hasEmbeddedAudio: false,
  };
}

function specificFields(
  base: TimelineItemView,
  item: TimelineItemView,
  binItem: StudioMediaBinItem | undefined,
): Partial<TimelineItemView> {
  if (base.mediaKind === "caption") return captionFields(item, binItem);
  if (base.mediaKind === "audio") return audioFields(item, binItem);
  if (base.mediaKind === "video") return videoFields(item, binItem);
  return imageFields(item, binItem);
}

export function materializeClipItem(
  item: TimelineItemView,
  track: TimelineTrackView,
  binItems: readonly StudioMediaBinItem[],
): TimelineItemView {
  if (item.kind === "gap") return item;
  const binItem = binItems.find((candidate) => candidate.id === (item.sourceId ?? item.id));
  const base = clipBase(item, track, binItem);
  return { ...base, ...specificFields(base, item, binItem) };
}

export function materializeTimelineModel(
  model: TimelineViewModel,
  binItems: readonly StudioMediaBinItem[] = [],
): TimelineViewModel {
  const tracks = model.tracks.map((track) => ({
    ...track,
    muted: coalesce(track.muted, false),
    locked: coalesce(track.locked, false),
    hidden: coalesce(track.hidden, false),
    items: track.items.map((item) => materializeClipItem(item, track, binItems)),
  }));
  return {
    ...model,
    widthPx: coalesce(model.widthPx, 1920),
    heightPx: coalesce(model.heightPx, 1080),
    colorSpace: coalesce(model.colorSpace, "rec709"),
    audioSampleRateHz: coalesce(model.audioSampleRateHz, 48_000),
    tracks,
  };
}
