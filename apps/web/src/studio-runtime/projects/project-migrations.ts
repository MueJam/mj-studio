import type { ComponentDefinition } from "@muejam/sdk";
import type { AudioDuckingConfig } from "../extensions/inspector/ducking-config";
import type { StudioMediaBinItem } from "../stage/types";
import type { TimelineBookmark, TimelineViewModel } from "../timeline/types";
import {
  MAX_PROJECT_IMPORT_BYTES,
  PROJECT_SCHEMA_VERSION,
  PROJECT_SCHEMA_VERSION_V1,
  PROJECT_SCHEMA_VERSION_V2,
} from "./project-schema-constants";

export { MAX_PROJECT_IMPORT_BYTES } from "./project-schema-constants";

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
  readonly components?: readonly ComponentDefinition[];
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

type ProjectSchemaModule = typeof import("./project-schema");

let schemaModulePromise: Promise<ProjectSchemaModule> | null = null;

/** Lazy-loads zod-backed validation so the studio entry chunk stays small on first paint. */
function loadProjectSchema(): Promise<ProjectSchemaModule> {
  schemaModulePromise ??= import("./project-schema");
  return schemaModulePromise;
}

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
    ...(doc.components !== undefined ? { components: doc.components } : {}),
  };
}

export async function serializeProjectDocument(doc: StudioProjectDocument): Promise<string> {
  const persisted = stripRuntimeFields(doc);
  const { projectDocumentSchema } = await loadProjectSchema();
  const parsed = projectDocumentSchema.safeParse(persisted);
  if (!parsed.success) {
    throw new Error(`Refusing to serialize invalid project: ${formatZodError(parsed.error)}`);
  }
  return JSON.stringify(parsed.data);
}

function isSupportedSchemaVersion(version: unknown): boolean {
  return (
    version === PROJECT_SCHEMA_VERSION ||
    version === PROJECT_SCHEMA_VERSION_V2 ||
    version === PROJECT_SCHEMA_VERSION_V1
  );
}

function prepareVersionedRecord(record: Record<string, unknown>): Record<string, unknown> {
  if (record.schemaVersion === PROJECT_SCHEMA_VERSION) return record;
  if (record.schemaVersion === PROJECT_SCHEMA_VERSION_V2) {
    return { ...record, schemaVersion: PROJECT_SCHEMA_VERSION, components: [] };
  }
  return {
    ...record,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    bookmarks: Array.isArray(record.bookmarks) ? record.bookmarks : [],
    components: [],
  };
}

async function parseCurrentRecord(
  record: Record<string, unknown>,
): Promise<StudioProjectDocument | null> {
  const { projectDocumentSchema } = await loadProjectSchema();
  const parsed = projectDocumentSchema.safeParse(prepareVersionedRecord(record));
  if (!parsed.success) return null;
  return {
    ...parsed.data,
    binItems: parsed.data.binItems as readonly StudioMediaBinItem[],
    bookmarks: parsed.data.bookmarks ?? [],
    components: parsed.data.components ?? [],
  };
}

export async function parseProjectImport(raw: string): Promise<ProjectParseResult> {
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
  const { projectDocumentSchema } = await loadProjectSchema();
  const parsed = projectDocumentSchema.safeParse(prepareVersionedRecord(record));
  if (!parsed.success) {
    return { ok: false, code: "invalid_schema", message: formatZodError(parsed.error) };
  }
  return {
    ok: true,
    project: {
      ...parsed.data,
      binItems: parsed.data.binItems as readonly StudioMediaBinItem[],
      bookmarks: parsed.data.bookmarks ?? [],
      components: parsed.data.components ?? [],
    },
  };
}

export interface LegacyProjectShape {
  readonly title: string;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
}

export async function migrateLegacyProject(
  id: string,
  nowMs: number,
  legacy: LegacyProjectShape,
): Promise<StudioProjectDocument | null> {
  const { projectDocumentSchema, storedBinItemSchema, timelineViewModelSchema } =
    await loadProjectSchema();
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

function parseRecordObject(raw: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function parseStoredLegacyRecord(
  record: Record<string, unknown>,
  id: string,
  nowMs: number,
): Promise<StudioProjectDocument | null> {
  if (typeof record.model !== "object" || !Array.isArray(record.binItems)) return null;
  return migrateLegacyProject(id, nowMs, {
    title: typeof record.title === "string" ? record.title : "Launch reel",
    model: record.model as TimelineViewModel,
    binItems: record.binItems as StudioMediaBinItem[],
  });
}

/** Migrates the old unversioned localStorage project shape, or parses a current document. */
export async function parseStoredProject(
  raw: string,
  fallbackId: string,
  nowMs: number,
): Promise<StudioProjectDocument | null> {
  const record = parseRecordObject(raw);
  if (record === null) return null;
  return record.schemaVersion === undefined
    ? parseStoredLegacyRecord(record, fallbackId, nowMs)
    : parseCurrentRecord(record);
}

export async function parseLegacyLocalStorageProject(
  raw: string,
  id: string,
  nowMs: number,
): Promise<StudioProjectDocument | null> {
  const record = parseRecordObject(raw);
  if (record === null) return null;
  return parseStoredLegacyRecord(record, id, nowMs);
}
