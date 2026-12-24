import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { fallbackAssetId } from "../timeline/materialize";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "../timeline/types";
import { createIdentityTransform } from "../timeline/types";
import { DEFAULT_BIN_ITEMS, DEFAULT_TIMELINE_MODEL } from "../viewport/default-bridge";
import type { StudioMediaBinItem } from "../viewport/types";
import type { StudioProjectDocument } from "./project-migrations";
import { PROJECT_SCHEMA_VERSION } from "./project-schema-constants";

export interface ProjectSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAtMs: number;
  readonly clipCount: number;
  readonly mediaCount: number;
}

export type BinSortKey = "recent" | "name" | "duration";

export function summarizeProject(doc: StudioProjectDocument): ProjectSummary {
  const clipCount = doc.timeline.tracks.reduce((count, track) => count + track.items.length, 0);
  return {
    id: doc.id,
    title: doc.title,
    updatedAtMs: doc.updatedAtMs,
    clipCount,
    mediaCount: doc.binItems.length,
  };
}

export function createSeedProject(nowMs: number): StudioProjectDocument {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: "launch-reel",
    title: "Launch reel",
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    timeline: DEFAULT_TIMELINE_MODEL,
    binItems: DEFAULT_BIN_ITEMS,
    bookmarks: [],
    components: [],
  };
}

function emptyTrack(
  trackId: string,
  kind: TimelineTrackView["kind"],
  label: string,
): TimelineTrackView {
  return { trackId, kind, label, items: [] };
}

export function createEmptyProject(
  id: string,
  title: string,
  nowMs: number,
  fpsNum = 30,
  fpsDen = 1,
): StudioProjectDocument {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id,
    title: title.trim().slice(0, 80) || "Untitled project",
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    timeline: {
      durationFlicks: 0,
      fpsNum,
      fpsDen,
      tracks: [
        emptyTrack("trk-overlay", "overlay", "Video 2"),
        emptyTrack("trk-main", "main", "Video 1"),
        emptyTrack("trk-audio", "audio", "Audio"),
        emptyTrack("trk-caption", "caption", "Captions"),
      ],
    },
    binItems: [],
    bookmarks: [],
    components: [],
  };
}

function quantizeToFrame(flicks: number, fpsNum: number, fpsDen: number): number {
  const safeFlicks = Number.isFinite(flicks) ? Math.max(0, flicks) : 0;
  const frameFlicks = Math.max(
    1,
    Math.round((FLICKS_PER_SECOND * Math.max(1, fpsDen)) / Math.max(1, fpsNum)),
  );
  return Math.round(safeFlicks / frameFlicks) * frameFlicks;
}

export function buildClipItemFromBin(
  binItem: StudioMediaBinItem,
  clipId: string,
  startFlicks: number,
  existingSourceId?: string,
): TimelineItemView {
  const mediaKind = binItem.kind;
  const captionText = binItem.title;
  const base = {
    id: clipId,
    kind: "clip" as const,
    label: binItem.title,
    startFlicks,
    durationFlicks: binItem.durationFlicks,
    sourceId: existingSourceId ?? binItem.id,
    mediaKind,
    assetId: binItem.assetId ?? fallbackAssetId(binItem.id),
    sourceInFlicks: 0,
    gainLinear: 1,
    audioMuted: false,
    colorSpace: "rec709" as const,
    transform: createIdentityTransform(binItem.fitMode),
  };
  const common = {
    ...base,
    ...(binItem.waveform !== undefined && binItem.waveform.length > 0
      ? { peaks: binItem.waveform }
      : {}),
  };
  if (binItem.kind === "caption") {
    return {
      ...common,
      captionText,
      captionFontFamily: "Inter",
      captionFontSizePx: 48,
      hasEmbeddedAudio: false,
    };
  }
  if (binItem.kind === "audio") {
    return {
      ...common,
      speedMultiplier: binItem.speedMultiplier,
      sampleRateHz: 48_000,
      audioRole: "other",
      hasEmbeddedAudio: true,
    };
  }
  return {
    ...common,
    speedMultiplier: binItem.kind === "video" ? binItem.speedMultiplier : 1,
    masterWidthPx: binItem.widthPx ?? 1920,
    masterHeightPx: binItem.heightPx ?? 1080,
    hasEmbeddedAudio: binItem.hasAudio ?? binItem.kind === "video",
  };
}

function trackKindForMedia(kind: StudioMediaBinItem["kind"]): TimelineTrackView["kind"] {
  if (kind === "audio") return "audio";
  if (kind === "caption") return "caption";
  return "main";
}

function trackEndFlicks(track: TimelineTrackView): number {
  return track.items.reduce(
    (end, item) => Math.max(end, item.startFlicks + item.durationFlicks),
    0,
  );
}

function uniqueItemId(
  track: TimelineTrackView,
  baseId: string,
  allIds: ReadonlySet<string>,
): string {
  let candidate = `${baseId}-clip`;
  let suffix = 1;
  while (track.items.some((item) => item.id === candidate) || allIds.has(candidate)) {
    suffix += 1;
    candidate = `${baseId}-clip-${suffix}`;
  }
  return candidate;
}

function allTimelineItemIds(model: TimelineViewModel): Set<string> {
  const ids = new Set<string>();
  for (const track of model.tracks) {
    for (const item of track.items) ids.add(item.id);
  }
  return ids;
}

function withClipOnTrack(
  doc: StudioProjectDocument,
  trackKind: TimelineTrackView["kind"],
  buildClip: (track: TimelineTrackView, startFlicks: number) => TimelineItemView,
  requestedStartFlicks: number | undefined,
  nowMs: number,
): StudioProjectDocument {
  const track = doc.timeline.tracks.find((candidate) => candidate.kind === trackKind);
  if (!track) return doc;
  const quantized =
    requestedStartFlicks === undefined
      ? trackEndFlicks(track)
      : quantizeToFrame(requestedStartFlicks, doc.timeline.fpsNum, doc.timeline.fpsDen);
  const clip = buildClip(track, quantized);
  const tracks = doc.timeline.tracks.map((candidate) =>
    candidate.trackId === track.trackId
      ? { ...candidate, items: [...candidate.items, clip] }
      : candidate,
  );
  const endFlicks = clip.startFlicks + clip.durationFlicks;
  const timeline: TimelineViewModel = {
    ...doc.timeline,
    tracks,
    durationFlicks: Math.max(doc.timeline.durationFlicks, endFlicks),
  };
  return { ...doc, updatedAtMs: nowMs, timeline };
}

export function addImportedMediaToProject(
  doc: StudioProjectDocument,
  item: StudioMediaBinItem,
  nowMs: number,
): StudioProjectDocument {
  if (doc.binItems.some((candidate) => candidate.id === item.id)) return doc;
  const withItem: StudioProjectDocument = { ...doc, binItems: [...doc.binItems, item] };
  const trackKind = trackKindForMedia(item.kind);
  const track = withItem.timeline.tracks.find((candidate) => candidate.kind === trackKind);
  if (!track) return { ...withItem, updatedAtMs: nowMs };
  const allIds = allTimelineItemIds(withItem.timeline);
  return withClipOnTrack(
    withItem,
    trackKind,
    (targetTrack, startFlicks) =>
      buildClipItemFromBin(item, uniqueItemId(targetTrack, item.id, allIds), startFlicks, item.id),
    // Audio imports land at 0 so voice/music layers stack at the head of the timeline and can
    // then be slid or trimmed freely over existing audio; video/image imports append after Main.
    item.kind === "audio" ? 0 : undefined,
    nowMs,
  );
}

export function addBinItemToTimeline(
  doc: StudioProjectDocument,
  binItemId: string,
  startFlicks: number | undefined,
  nowMs: number,
): StudioProjectDocument {
  const item = doc.binItems.find((candidate) => candidate.id === binItemId);
  if (!item) return doc;
  const trackKind = trackKindForMedia(item.kind);
  const allIds = allTimelineItemIds(doc.timeline);
  return withClipOnTrack(
    doc,
    trackKind,
    (targetTrack, computedStart) =>
      buildClipItemFromBin(
        item,
        uniqueItemId(targetTrack, item.id, allIds),
        computedStart,
        item.id,
      ),
    startFlicks,
    nowMs,
  );
}

function timelineDurationAfterRemoval(tracks: readonly TimelineTrackView[]): number {
  let end = 0;
  for (const track of tracks) end = Math.max(end, trackEndFlicks(track));
  return end;
}

function packMainTrackAfterRemoval(items: readonly TimelineItemView[]): TimelineItemView[] {
  const ordered = [...items].sort(
    (a, b) => a.startFlicks - b.startFlicks || a.id.localeCompare(b.id),
  );
  let cursor = 0;
  return ordered.map((item) => {
    const packed = { ...item, startFlicks: cursor };
    cursor += item.durationFlicks;
    return packed;
  });
}

export function removeBinItemFromProject(
  doc: StudioProjectDocument,
  binItemId: string,
): StudioProjectDocument {
  if (!doc.binItems.some((item) => item.id === binItemId)) return doc;
  const binItems = doc.binItems.filter((item) => item.id !== binItemId);
  const tracks = doc.timeline.tracks.map((track) => {
    const kept = track.items.filter((item) => item.sourceId !== binItemId);
    // Main must stay contiguous from 0 (no implicit holes). Repack existing gaps/clips after
    // removing linked media references so the next kernel load remains valid.
    return {
      ...track,
      items: track.kind === "main" ? packMainTrackAfterRemoval(kept) : kept,
    };
  });
  return {
    ...doc,
    binItems,
    timeline: {
      ...doc.timeline,
      tracks,
      durationFlicks: timelineDurationAfterRemoval(tracks),
    },
  };
}
