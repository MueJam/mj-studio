import { FLICKS_PER_SECOND, MAX_FLICKS_INT53 } from "@muejam/sdk";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import { PROJECT_SCHEMA_VERSION } from "../../../studio-runtime/projects/project-schema-constants";
import type { StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import {
  createIdentityTransform,
  type TimelineAudioRole,
  type TimelineFitMode,
  type TimelineItemView,
  type TimelineMediaKind,
  type TimelineTrackView,
  type TimelineTransformView,
} from "../../../studio-runtime/timeline/types";
import type { ClipMediaRef, LegacyTimelineItem, LegacyTimelineLayer } from "./legacy-blocks-types";

const DEFAULT_WIDTH_PX = 1920;
const DEFAULT_HEIGHT_PX = 1080;
const DEFAULT_FPS_NUM = 30;
const DEFAULT_FPS_DEN = 1;
const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/;

export function secondsToSafeFlicks(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  const flicks = Math.round(seconds * FLICKS_PER_SECOND);
  return Number.isSafeInteger(flicks) && flicks > 0 ? Math.min(flicks, MAX_FLICKS_INT53) : 0;
}

export function flicksToSeconds(flicks: number): number {
  return Number.isFinite(flicks) && flicks > 0
    ? Number((flicks / FLICKS_PER_SECOND).toFixed(6))
    : 0;
}

export function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 95);
  return SAFE_ID_RE.test(cleaned) ? cleaned : fallback;
}

const clamp = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val));
const safeNum = (val: unknown, fallback: number) =>
  typeof val === "number" && Number.isFinite(val) ? val : fallback;

function mapFitMode(fit: string | undefined): TimelineFitMode {
  if (fit === "cover" || fit === "crop" || fit === "fill") return "cover";
  return fit === "native" ? "native" : "contain";
}

function mapMediaKind(type: LegacyTimelineItem["type"]): TimelineMediaKind {
  if (type === "text" || type === "subtitle") return "caption";
  if (type === "audio" || type === "voice" || type === "music" || type === "sfx") return "audio";
  return type === "image" ? "image" : "video";
}

function mapAudioRole(type: LegacyTimelineItem["type"]): TimelineAudioRole | undefined {
  if (type === "voice") return "voice";
  if (type === "music") return "music";
  return type === "audio" || type === "sfx" ? "other" : undefined;
}

function normLegacyOffset(raw: number): number {
  return Math.abs(raw) > 2 ? 0.5 + raw / 100 : 0.5 + raw;
}

function mapTransform(item: LegacyTimelineItem): TimelineTransformView {
  const base = createIdentityTransform(mapFitMode(item.transform?.fit ?? item.fit));
  const t = item.transform;
  const rawScale = safeNum(t?.scale, 1);
  return {
    positionNorm: {
      xNorm: normLegacyOffset(safeNum(t?.x, 0)),
      yNorm: normLegacyOffset(safeNum(t?.y, 0)),
    },
    anchorNorm: base.anchorNorm,
    scale: { x: rawScale > 0 ? rawScale : 1, y: rawScale > 0 ? rawScale : 1 },
    rotationRad: (safeNum(t?.rotation, 0) * Math.PI) / 180,
    fitMode: base.fitMode,
    opacityNorm: clamp(safeNum(item.opacity, 1), 0, 1),
  };
}

function isLegacyItem(value: unknown): value is LegacyTimelineItem {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const o = value as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.type === "string" &&
    typeof o.start === "number" &&
    typeof o.duration === "number"
  );
}

function extractLayerFlags(obj: Readonly<Record<string, unknown>>) {
  return {
    ...(typeof obj.name === "string" ? { name: obj.name } : {}),
    ...(typeof obj.isLocked === "boolean" ? { isLocked: obj.isLocked } : {}),
    ...(typeof obj.isVisible === "boolean" ? { isVisible: obj.isVisible } : {}),
    ...(typeof obj.isMuted === "boolean" ? { isMuted: obj.isMuted } : {}),
  };
}

function parseLayerRecord(candidate: unknown, idx: number): LegacyTimelineLayer | null {
  if (candidate === null || typeof candidate !== "object") return null;
  const obj = candidate as Record<string, unknown>;
  const clips = Array.isArray(obj.clips) ? obj.clips.filter(isLegacyItem) : [];
  const type = obj.type === "audio" || obj.type === "text" ? obj.type : "visual";
  return {
    id: typeof obj.id === "string" ? obj.id : `layer-${idx}`,
    type,
    order: typeof obj.order === "number" ? obj.order : idx,
    ...extractLayerFlags(obj),
    clips,
  };
}

function extractFlatClips(rec: Readonly<Record<string, unknown>>): LegacyTimelineLayer[] {
  const flatRaw = rec.timelineItems ?? rec.items ?? rec.clips;
  const items = Array.isArray(flatRaw) ? flatRaw.filter(isLegacyItem) : [];
  return items.length > 0
    ? [{ id: "layer-main", type: "visual", order: 0, name: "Video 1", clips: items }]
    : [];
}

function positiveRounded(value: unknown, min: number, fallback: number): number {
  return typeof value === "number" && value >= min ? Math.round(value) : fallback;
}

export function extractLayersAndItems(raw: unknown) {
  const defaults = {
    layers: [] as readonly LegacyTimelineLayer[],
    revision: 0,
    widthPx: DEFAULT_WIDTH_PX,
    heightPx: DEFAULT_HEIGHT_PX,
    fpsNum: DEFAULT_FPS_NUM,
    fpsDen: DEFAULT_FPS_DEN,
    rawRecord: {} as Readonly<Record<string, unknown>>,
  };
  if (Array.isArray(raw)) {
    return { ...defaults, layers: extractFlatClips({ items: raw }) };
  }
  if (raw === null || typeof raw !== "object") return defaults;
  const rec = raw as Record<string, unknown>;
  const layers = Array.isArray(rec.layers)
    ? rec.layers
        .map((c, idx) => parseLayerRecord(c, idx))
        .filter((l): l is LegacyTimelineLayer => l !== null)
    : extractFlatClips(rec);
  const rev = rec.revision;
  return {
    layers,
    revision: typeof rev === "number" && Number.isSafeInteger(rev) && rev >= 0 ? rev : 0,
    widthPx: positiveRounded(rec.width, 16, DEFAULT_WIDTH_PX),
    heightPx: positiveRounded(rec.height, 16, DEFAULT_HEIGHT_PX),
    fpsNum: positiveRounded(rec.fps, 1, DEFAULT_FPS_NUM),
    fpsDen: DEFAULT_FPS_DEN,
    rawRecord: rec,
  };
}

function extractCaptionFields(item: LegacyTimelineItem, mediaKind: TimelineMediaKind) {
  if (mediaKind !== "caption") return {};
  const text = typeof item.content === "string" ? item.content.trim().slice(0, 4_096) : "";
  const font =
    typeof item.textStyle?.fontFamily === "string" ? item.textStyle.fontFamily.trim() : "";
  const size = safeNum(item.textStyle?.fontSize, 0);
  return {
    ...(text.length > 0 ? { captionText: text } : {}),
    ...(font.length > 0 ? { captionFontFamily: font.slice(0, 128) } : {}),
    ...(size > 0 ? { captionFontSizePx: Math.min(1024, size) } : {}),
  };
}

function buildMediaRef(id: string, item: LegacyTimelineItem): ClipMediaRef {
  const url = typeof item.url === "string" ? item.url : undefined;
  const audioUrl = typeof item.audioUrl === "string" ? item.audioUrl : undefined;
  const isLocal =
    item.storageMode === "local" ||
    typeof item.localMediaId === "string" ||
    (url?.startsWith("blob:") ?? false) ||
    (audioUrl?.startsWith("blob:") ?? false);
  return {
    clipId: id,
    ...(url !== undefined ? { url } : {}),
    ...(audioUrl !== undefined ? { audioUrl } : {}),
    ...(item.localMediaId !== undefined ? { localMediaId: item.localMediaId } : {}),
    storageMode: isLocal ? "local" : "cloud",
    ...(item.uploadStatus !== undefined ? { uploadStatus: item.uploadStatus } : {}),
  };
}

function convertLegacyItem(item: LegacyTimelineItem, idx: number, usedIds: Set<string>) {
  const baseId = sanitizeId(item.id, `clip-${idx}`);
  const id = usedIds.has(baseId) ? `${baseId}_${idx}` : baseId;
  usedIds.add(id);

  const mediaKind = mapMediaKind(item.type);
  const audioRole = mapAudioRole(item.type);
  const view: TimelineItemView = {
    id,
    kind: "clip",
    label: (item.name ?? item.content ?? item.type).trim().slice(0, 120) || id,
    startFlicks: secondsToSafeFlicks(item.start),
    durationFlicks: Math.max(1, secondsToSafeFlicks(item.duration)),
    mediaKind,
    sourceInFlicks: secondsToSafeFlicks(item.mediaStartOffset ?? item.trimStart ?? 0),
    speedMultiplier: clamp(safeNum(item.playbackRate, 1), 0.0625, 64),
    gainLinear: clamp(safeNum(item.volume, 1), 0, 16),
    audioMuted: item.isMuted === true,
    transform: mapTransform(item),
    ...(audioRole !== undefined ? { audioRole } : {}),
    ...extractCaptionFields(item, mediaKind),
  };
  return { view, mediaRef: buildMediaRef(id, item) };
}

function buildBinItem(item: LegacyTimelineItem, view: TimelineItemView): StudioMediaBinItem | null {
  if (view.mediaKind !== "video" && view.mediaKind !== "image" && view.mediaKind !== "audio") {
    return null;
  }
  const sourceUrl =
    item.url ?? item.audioUrl ?? (item.content?.startsWith("http") ? item.content : undefined);
  return {
    id: `bin_${view.id}`,
    title: view.label.slice(0, 80),
    kind: view.mediaKind,
    durationFlicks: view.durationFlicks,
    fitMode: view.transform?.fitMode ?? "contain",
    speedMultiplier: view.speedMultiplier ?? 1,
    ...(sourceUrl !== undefined ? { sourceUrl } : {}),
  };
}

function defaultTracks(): TimelineTrackView[] {
  return [
    { trackId: "trk-overlay", kind: "overlay", label: "Video 2", items: [] },
    { trackId: "trk-main", kind: "main", label: "Video 1", items: [] },
    { trackId: "trk-audio", kind: "audio", label: "Audio", items: [] },
    { trackId: "trk-caption", kind: "caption", label: "Captions", items: [] },
  ];
}

function buildTrackKind(layer: LegacyTimelineLayer, idx: number): TimelineTrackView["kind"] {
  if (layer.type === "audio") return "audio";
  if (layer.type === "text") return "caption";
  return idx === 0 ? "main" : "overlay";
}

export interface DecodedProjectResult {
  readonly doc: StudioProjectDocument;
  readonly revision: number;
  readonly rawBlocksJson: Readonly<Record<string, unknown>>;
  readonly clipMediaRefs: Readonly<Record<string, ClipMediaRef>>;
}

/**
 * Decodes legacy `Voice_Studio.projects.blocks_json` into the native `StudioProjectDocument`
 * while retaining revision metadata and per-clip media/local-first references.
 */
export function decodeLegacyBlocksJson(
  raw: unknown,
  meta: { readonly id: string; readonly title: string; readonly timestampMs: number },
): DecodedProjectResult {
  const parsed = extractLayersAndItems(raw);
  const usedIds = new Set<string>();
  const clipMediaRefs: Record<string, ClipMediaRef> = {};
  const binItems: StudioMediaBinItem[] = [];
  let maxEndFlicks = 0;

  const sortedLayers = [...parsed.layers].sort((a, b) => a.order - b.order);
  const tracks: TimelineTrackView[] = sortedLayers.map((layer, layerIdx) => {
    const items = layer.clips.map((clip, clipIdx) => {
      const converted = convertLegacyItem(clip, clipIdx, usedIds);
      clipMediaRefs[converted.view.id] = converted.mediaRef;
      const bin = buildBinItem(clip, converted.view);
      if (bin !== null) binItems.push(bin);
      maxEndFlicks = Math.max(
        maxEndFlicks,
        converted.view.startFlicks + converted.view.durationFlicks,
      );
      return converted.view;
    });
    return {
      trackId: sanitizeId(layer.id, `trk-${layerIdx}`),
      kind: buildTrackKind(layer, layerIdx),
      label: (layer.name ?? `${layer.type} ${layerIdx + 1}`).slice(0, 80),
      items,
      ...(layer.isMuted !== undefined ? { muted: layer.isMuted } : {}),
      ...(layer.isLocked !== undefined ? { locked: layer.isLocked } : {}),
      ...(layer.isVisible === false ? { hidden: true } : {}),
    };
  });

  return {
    revision: parsed.revision,
    rawBlocksJson: parsed.rawRecord,
    clipMediaRefs,
    doc: {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: meta.id,
      title: meta.title.trim().slice(0, 80) || "Untitled project",
      createdAtMs: meta.timestampMs,
      updatedAtMs: meta.timestampMs,
      timeline: {
        durationFlicks: maxEndFlicks,
        fpsNum: parsed.fpsNum,
        fpsDen: parsed.fpsDen,
        widthPx: parsed.widthPx,
        heightPx: parsed.heightPx,
        tracks: tracks.length > 0 ? tracks : defaultTracks(),
      },
      binItems,
      bookmarks: [],
      components: [],
    },
  };
}

export { encodeLegacyBlocksJson } from "./legacy-blocks-encode";
