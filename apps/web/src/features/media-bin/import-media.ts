import type { IngestMediaMetadata } from "@muejam/media-engine/ingest";
import type { StudioMediaBinItem } from "../viewport/types";
import type { MediaAssetStore } from "./asset-store";
import type { MediaIngestPayload } from "./media-ingest-protocol";
import {
  computeAssetDigestHex,
  detectImportableKind,
  FALLBACK_MEDIA_DURATION_FLICKS,
  type ImportableMediaKind,
  MAX_IMPORT_FILE_BYTES,
  titleFromFileName,
} from "./media-kinds";
import { createMediaThumbnail, type ImageDimensions, measureImageFile } from "./thumbnail";

export interface PrepareMediaDeps {
  readonly ingest?: (file: File) => Promise<MediaIngestPayload>;
  readonly thumbnail?: (
    file: File,
    kind: "video" | "image" | "audio" | "caption",
  ) => Promise<Uint8Array | null>;
  readonly imageSize?: (file: File) => Promise<ImageDimensions | null>;
  readonly digest?: (bytes: Uint8Array) => Promise<string>;
}

export interface PrepareMediaParams {
  readonly file: File;
  readonly projectId: string;
  readonly itemId: string;
  readonly assetStore: MediaAssetStore;
  readonly deps?: PrepareMediaDeps;
}

export interface PreparedMedia {
  readonly item: StudioMediaBinItem;
  readonly thumbnailBytes: Uint8Array | null;
}

type ThumbnailKind = "video" | "image" | "audio" | "caption";

function validateFile(file: File): ImportableMediaKind {
  const kind = detectImportableKind(file);
  if (kind === null) throw new Error(`Unsupported media type: ${file.name}`);
  if (file.size <= 0) throw new Error(`${file.name} is empty.`);
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error(`${file.name} is larger than the local import limit.`);
  }
  return kind;
}

async function buildThumbnail(
  file: File,
  kind: ThumbnailKind,
  deps: PrepareMediaDeps,
): Promise<Uint8Array | null> {
  const thumbnailFn = deps.thumbnail ?? createMediaThumbnail;
  try {
    return await thumbnailFn(file, kind);
  } catch {
    return null;
  }
}

function baseItem(
  file: File,
  itemId: string,
  assetId: string,
  kind: StudioMediaBinItem["kind"],
): StudioMediaBinItem {
  return {
    id: itemId,
    title: titleFromFileName(file.name),
    kind,
    durationFlicks: FALLBACK_MEDIA_DURATION_FLICKS,
    fitMode: kind === "audio" ? "native" : "cover",
    speedMultiplier: 1,
    assetId,
    fileName: file.name.slice(0, 255),
    mimeType: file.type || `${kind}/*`,
  };
}

function optionalDimensions(dims: ImageDimensions | null): { widthPx?: number; heightPx?: number } {
  if (dims === null) return {};
  return { widthPx: dims.widthPx, heightPx: dims.heightPx };
}

async function writeThumbnail(
  assetStore: MediaAssetStore,
  projectId: string,
  assetId: string,
  thumbnailBytes: Uint8Array | null,
): Promise<void> {
  if (thumbnailBytes === null) return;
  await assetStore.writeAssetFile(projectId, assetId, "thumb", thumbnailBytes);
}

async function prepareImage(
  params: PrepareMediaParams,
  assetId: string,
  bytes: Uint8Array,
): Promise<PreparedMedia> {
  const deps = params.deps ?? {};
  const [thumbnailBytes, dims] = await Promise.all([
    buildThumbnail(params.file, "image", deps),
    (deps.imageSize ?? measureImageFile)(params.file),
  ]);
  await params.assetStore.writeOriginal(params.projectId, assetId, bytes);
  await writeThumbnail(params.assetStore, params.projectId, assetId, thumbnailBytes);
  const item: StudioMediaBinItem = {
    ...baseItem(params.file, params.itemId, assetId, "image"),
    hasAudio: false,
    waveform: [],
    proxyStatus: "none",
    ...optionalDimensions(dims),
  };
  return { item, thumbnailBytes };
}

async function writeAvAssetFiles(
  assetStore: MediaAssetStore,
  projectId: string,
  assetId: string,
  bytes: Uint8Array,
  ingest: MediaIngestPayload,
  thumbnailBytes: Uint8Array | null,
): Promise<void> {
  await assetStore.writeOriginal(projectId, assetId, bytes);
  if (ingest.peaksBytes !== null) {
    await assetStore.writeAssetFile(projectId, assetId, "peaks", ingest.peaksBytes);
  }
  if (ingest.proxyBytes !== null) {
    await assetStore.writeAssetFile(projectId, assetId, "proxy", ingest.proxyBytes);
  }
  await writeThumbnail(assetStore, projectId, assetId, thumbnailBytes);
}

function avDurationFlicks(metadata: IngestMediaMetadata): number {
  return Math.max(
    1,
    metadata.containerDurationFlicks,
    metadata.video?.durationFlicks ?? 0,
    metadata.audio?.durationFlicks ?? 0,
  );
}

function avDimensions(metadata: IngestMediaMetadata): { widthPx?: number; heightPx?: number } {
  const video = metadata.video;
  if (video === null) return {};
  return { widthPx: video.masterWidthPx, heightPx: video.masterHeightPx };
}

async function prepareAudioVideo(
  params: PrepareMediaParams,
  kind: "video" | "audio",
  assetId: string,
  bytes: Uint8Array,
): Promise<PreparedMedia> {
  const deps = params.deps ?? {};
  const ingestRunner = deps.ingest ?? (await import("./media-ingest-client")).runMediaIngest;
  const [ingest, thumbnailBytes] = await Promise.all([
    ingestRunner(params.file),
    buildThumbnail(params.file, kind, deps),
  ]);
  await writeAvAssetFiles(
    params.assetStore,
    params.projectId,
    assetId,
    bytes,
    ingest,
    thumbnailBytes,
  );
  const metadata = ingest.metadata;
  const hasVideo = metadata.video !== null;
  const item: StudioMediaBinItem = {
    ...baseItem(params.file, params.itemId, assetId, hasVideo ? "video" : "audio"),
    durationFlicks: Math.round(avDurationFlicks(metadata)),
    hasAudio: metadata.audio !== null,
    ...(ingest.waveform.length > 0 ? { waveform: ingest.waveform } : {}),
    proxyStatus: ingest.proxy.status === "written" ? "written" : "skipped",
    ...avDimensions(metadata),
  };
  return { item, thumbnailBytes };
}

export async function prepareImportedMedia(params: PrepareMediaParams): Promise<PreparedMedia> {
  const kind = validateFile(params.file);
  const bytes = new Uint8Array(await params.file.arrayBuffer());
  const digestFn = params.deps?.digest ?? computeAssetDigestHex;
  const assetId = await digestFn(bytes);
  if (kind === "image") return prepareImage(params, assetId, bytes);
  return prepareAudioVideo(params, kind, assetId, bytes);
}
