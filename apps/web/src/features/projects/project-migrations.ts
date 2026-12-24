import type { AudioDuckingConfig } from "../inspector/ducking-config";
import type { TimelineBookmark, TimelineViewModel } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";
import {
  MAX_PROJECT_IMPORT_BYTES,
  PROJECT_SCHEMA_VERSION,
  PROJECT_SCHEMA_VERSION_V1,
  projectDocumentSchema,
  storedBinItemSchema,
  timelineViewModelSchema,
} from "./project-schema";

export { MAX_PROJECT_IMPORT_BYTES } from "./project-schema";

export interface StudioProjectDocument {
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly id: string;
  readonly title: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly timeline: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly bookmarks?: readonly TimelineBookmark[];
  /** Persisted project-level bus setting (outside kernel CBOR undo history). */
  readonly audioDucking?: AudioDuckingConfig;
}

export type ProjectParseResult =
  | { readonly ok: true; readonly project: StudioProjectDocument }
  | { readonly ok: false; readonly code: ProjectParseErrorCode; readonly message: string };

export type ProjectParseErrorCode =
  | "too_large"
  | "invalid_json"
  | "unsupported_version"
  | "invalid_schema"
  | "legacy_unavailable";

const UTF8_ENCODER = new TextEncoder();

function formatZodError(error: {
  readonly issues: readonly { readonly path: PropertyKey[]; readonly message: string }[];
}): string {
  const first = error.issues[0];
  if (!first) return "Project file is invalid.";
  const path = first.path.map(String).join(".");
  return path.length > 0 ? `${path}: ${first.message}` : first.message;
}

export function stripRuntimeBinItem(item: StudioMediaBinItem) {
  const base = {
    id: item.id,
    title: item.title,
    kind: item.kind,
    durationFlicks: item.durationFlicks,
    fitMode: item.fitMode,
    speedMultiplier: item.speedMultiplier,
  };
  return {
    ...base,
    ...(item.assetId !== undefined ? { assetId: item.assetId } : {}),
    ...(item.fileName !== undefined ? { fileName: item.fileName } : {}),
    ...(item.mimeType !== undefined ? { mimeType: item.mimeType } : {}),
    ...(item.widthPx !== undefined ? { widthPx: item.widthPx } : {}),
    ...(item.heightPx !== undefined ? { heightPx: item.heightPx } : {}),
    ...(item.hasAudio !== undefined ? { hasAudio: item.hasAudio } : {}),
    ...(item.waveform !== undefined ? { waveform: item.waveform } : {}),
    ...(item.proxyStatus !== undefined ? { proxyStatus: item.proxyStatus } : {}),
  };
}

export function stripRuntimeFields(doc: StudioProjectDocument): StudioProjectDocument {
  return {
    schemaVersion: doc.schemaVersion,
    id: doc.id,
    title: doc.title,
    createdAtMs: doc.createdAtMs,
    updatedAtMs: doc.updatedAtMs,
    timeline: doc.timeline,
    binItems: doc.binItems.map(stripRuntimeBinItem),
    ...(doc.bookmarks !== undefined ? { bookmarks: doc.bookmarks } : {}),
    ...(doc.audioDucking !== undefined ? { audioDucking: doc.audioDucking } : {}),
  };
}

export function serializeProjectDocument(doc: StudioProjectDocument): string {
  const persisted = stripRuntimeFields(doc);
  const parsed = projectDocumentSchema.safeParse(persisted);
  if (!parsed.success) {
    throw new Error(`Refusing to serialize invalid project: ${formatZodError(parsed.error)}`);
  }
  return JSON.stringify(parsed.data);
}

function isSupportedSchemaVersion(version: unknown): boolean {
  return version === PROJECT_SCHEMA_VERSION || version === PROJECT_SCHEMA_VERSION_V1;
}

function prepareVersionedRecord(record: Record<string, unknown>): Record<string, unknown> {
  if (record.schemaVersion !== PROJECT_SCHEMA_VERSION_V1) return record;
  return {
    ...record,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    bookmarks: Array.isArray(record.bookmarks) ? record.bookmarks : [],
  };
}

function parseCurrentRecord(record: Record<string, unknown>): StudioProjectDocument | null {
  const parsed = projectDocumentSchema.safeParse(prepareVersionedRecord(record));
  if (!parsed.success) return null;
  return {
    ...parsed.data,
    binItems: parsed.data.binItems as readonly StudioMediaBinItem[],
    bookmarks: parsed.data.bookmarks ?? [],
  };
}

export function parseProjectImport(raw: string): ProjectParseResult {
  if (UTF8_ENCODER.encode(raw).byteLength > MAX_PROJECT_IMPORT_BYTES) {
    return {
      ok: false,
      code: "too_large",
      message: `Project file exceeds ${Math.round(MAX_PROJECT_IMPORT_BYTES / 1024)} KiB import limit.`,
    };
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, code: "invalid_json", message: "Project file is not valid JSON." };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, code: "invalid_schema", message: "Project file must be a JSON object." };
  }
  const record = value as Record<string, unknown>;
  if (!isSupportedSchemaVersion(record.schemaVersion)) {
    return {
      ok: false,
      code: "unsupported_version",
      message: `Unsupported project schema version: ${String(record.schemaVersion ?? "missing")}.`,
    };
  }
  const parsed = projectDocumentSchema.safeParse(prepareVersionedRecord(record));
  if (!parsed.success) {
    return { ok: false, code: "invalid_schema", message: formatZodError(parsed.error) };
  }
  return {
    ok: true,
    project: { ...parsed.data, binItems: parsed.data.binItems as readonly StudioMediaBinItem[] },
  };
}

interface LegacyProjectShape {
  readonly title: string;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
}

export function migrateLegacyProject(
  id: string,
  nowMs: number,
  legacy: LegacyProjectShape,
): StudioProjectDocument | null {
  const timeline = timelineViewModelSchema.safeParse(legacy.model);
  if (!timeline.success) return null;
  const binItems: StudioMediaBinItem[] = [];
  for (const rawItem of legacy.binItems) {
    const parsed = storedBinItemSchema.safeParse(stripRuntimeBinItem(rawItem));
    if (!parsed.success) return null;
    binItems.push(parsed.data);
  }
  const title = legacy.title.trim().slice(0, 80) || "Launch reel";
  const candidate = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id,
    title,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    timeline: timeline.data,
    binItems,
    bookmarks: [],
  };
  const parsed = projectDocumentSchema.safeParse(candidate);
  if (!parsed.success) return null;
  return { ...parsed.data, binItems: parsed.data.binItems as readonly StudioMediaBinItem[] };
}

function parseLegacyRecord(
  record: Record<string, unknown>,
  fallbackId: string,
  nowMs: number,
): StudioProjectDocument | null {
  if (typeof record.model !== "object" || !Array.isArray(record.binItems)) return null;
  return migrateLegacyProject(fallbackId, nowMs, {
    title: typeof record.title === "string" ? record.title : "Launch reel",
    model: record.model as TimelineViewModel,
    binItems: record.binItems as StudioMediaBinItem[],
  });
}

/** Migrates the old unversioned localStorage project shape, or parses a current document. */
export function parseStoredProject(
  raw: string,
  fallbackId: string,
  nowMs: number,
): StudioProjectDocument | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return record.schemaVersion === undefined
    ? parseLegacyRecord(record, fallbackId, nowMs)
    : parseCurrentRecord(record);
}

export function parseLegacyLocalStorageProject(
  raw: string,
  id: string,
  nowMs: number,
): StudioProjectDocument | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.model !== "object" || !Array.isArray(record.binItems)) return null;
  return migrateLegacyProject(id, nowMs, {
    title: typeof record.title === "string" ? record.title : "Launch reel",
    model: record.model as TimelineViewModel,
    binItems: record.binItems as StudioMediaBinItem[],
  });
}
