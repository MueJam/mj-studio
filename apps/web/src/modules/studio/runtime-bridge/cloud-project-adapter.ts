import { z } from "zod";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import { decodeLegacyBlocksJson, encodeLegacyBlocksJson } from "./legacy-blocks-codec";
import type { ClipMediaRef } from "./legacy-blocks-types";

const cloudProjectRowSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  name: z.string().optional(),
  fpsNum: z.number().int().positive().max(240).optional(),
  fpsDen: z.number().int().positive().max(1001).optional(),
  updatedAt: z.string().optional(),
  createdAt: z.string().optional(),
  created_at: z.string().optional(),
  crated_at: z.string().optional(),
  blocksJson: z.unknown().optional(),
  blocks_json: z.unknown().optional(),
});

const cloudResponseSchema = z.object({
  project: cloudProjectRowSchema,
});

export type CloudProjectResult =
  | {
      readonly kind: "ok";
      readonly doc: StudioProjectDocument;
      readonly revision: number;
      readonly rawBlocksJson: Readonly<Record<string, unknown>>;
      readonly clipMediaRefs: Readonly<Record<string, ClipMediaRef>>;
    }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "not_found" }
  | { readonly kind: "corrupt"; readonly message: string }
  | { readonly kind: "offline"; readonly message: string };

export type SaveCloudBlocksResult =
  | {
      readonly kind: "ok";
      readonly revision: number;
      readonly blocksJson: Readonly<Record<string, unknown>>;
    }
  | {
      readonly kind: "conflict";
      readonly serverRevision: number;
      readonly serverBlocksJson: unknown;
    }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "not_found" }
  | { readonly kind: "error"; readonly message: string };

function parseTimestampMs(raw: string | undefined, fallbackMs: number): number {
  if (raw === undefined || raw.length === 0) return fallbackMs;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : fallbackMs;
}

function parseBlocksJson(
  raw: unknown,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw === "string") {
    try {
      const decoded: unknown = JSON.parse(raw);
      return typeof decoded === "object" ? { ok: true, value: decoded } : { ok: false };
    } catch {
      return { ok: false };
    }
  }
  return typeof raw === "object" ? { ok: true, value: raw } : { ok: false };
}

function adaptCloudRow(
  row: z.infer<typeof cloudProjectRowSchema>,
  nowMs: number,
): CloudProjectResult {
  const blocks = parseBlocksJson(row.blocksJson ?? row.blocks_json);
  if (!blocks.ok) {
    return { kind: "corrupt", message: "Cloud project blocks_json is malformed." };
  }
  const title = (row.title ?? row.name ?? "").trim() || row.id;
  const timestamp = parseTimestampMs(
    row.updatedAt ?? row.createdAt ?? row.created_at ?? row.crated_at,
    nowMs,
  );
  const decoded = decodeLegacyBlocksJson(blocks.value, {
    id: row.id,
    title,
    timestampMs: timestamp,
  });
  return {
    kind: "ok",
    doc: decoded.doc,
    revision: decoded.revision,
    rawBlocksJson: decoded.rawBlocksJson,
    clipMediaRefs: decoded.clipMediaRefs,
  };
}

function mapHttpError(status: number): CloudProjectResult {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 404) return { kind: "not_found" };
  return { kind: "offline", message: `API returned HTTP ${status}.` };
}

function mapSaveStatus(status: number): SaveCloudBlocksResult | null {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 404) return { kind: "not_found" };
  return null;
}

async function parseSaveResponse(
  response: Response,
  expectedRevision: number,
  fallbackBlocks: Record<string, unknown>,
): Promise<SaveCloudBlocksResult> {
  const authOrMiss = mapSaveStatus(response.status);
  if (authOrMiss !== null) return authOrMiss;
  if (response.status === 409) {
    const body = (await response.json().catch(() => ({}))) as {
      serverRevision?: unknown;
      serverBlocksJson?: unknown;
    };
    return {
      kind: "conflict",
      serverRevision: typeof body.serverRevision === "number" ? body.serverRevision : 0,
      serverBlocksJson: body.serverBlocksJson ?? null,
    };
  }
  if (!response.ok) return { kind: "error", message: `Save failed (HTTP ${response.status}).` };
  const okBody = (await response.json().catch(() => ({}))) as {
    revision?: unknown;
    blocksJson?: unknown;
  };
  const blocksJson =
    okBody.blocksJson !== null && typeof okBody.blocksJson === "object"
      ? (okBody.blocksJson as Record<string, unknown>)
      : fallbackBlocks;
  return {
    kind: "ok",
    revision: typeof okBody.revision === "number" ? okBody.revision : expectedRevision + 1,
    blocksJson,
  };
}

/**
 * Fetches an owned cloud project through same-origin `/api/projects/:id`.
 * Decodes both greenfield edge-api and legacy Hasura-prod `blocks_json` payloads.
 */
export async function fetchCloudProject(
  projectId: string,
  options: {
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly nowMs?: number;
  } = {},
): Promise<CloudProjectResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: "GET",
      credentials: "same-origin",
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    });
  } catch (error) {
    return {
      kind: "offline",
      message: error instanceof Error ? error.message : "Network error.",
    };
  }
  if (!response.ok) return mapHttpError(response.status);
  let rawJson: unknown;
  try {
    rawJson = await response.json();
  } catch {
    return { kind: "corrupt", message: "Invalid JSON response from project API." };
  }
  const parsed = cloudResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    return { kind: "corrupt", message: "Unexpected cloud project response schema." };
  }
  return adaptCloudRow(parsed.data.project, options.nowMs ?? Date.now());
}

/**
 * Persists a `StudioProjectDocument` back to `Voice_Studio.projects.blocks_json`
 * via optimistic concurrency (`expectedRevision`), surfacing `409` conflicts explicitly.
 */
export async function saveCloudProjectBlocks(
  projectId: string,
  doc: StudioProjectDocument,
  options: {
    readonly expectedRevision: number;
    readonly prevBlocksJson?: Readonly<Record<string, unknown>>;
    readonly clipMediaRefs?: Readonly<Record<string, ClipMediaRef>>;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<SaveCloudBlocksResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const blocksJson = encodeLegacyBlocksJson(doc, options.prevBlocksJson, options.clipMediaRefs);
  let response: Response;
  try {
    response = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/blocks`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: options.expectedRevision, blocksJson }),
    });
  } catch (error) {
    return { kind: "error", message: error instanceof Error ? error.message : "Network error." };
  }
  return parseSaveResponse(response, options.expectedRevision, blocksJson);
}

export { decodeLegacyBlocksJson, encodeLegacyBlocksJson } from "./legacy-blocks-codec";
export type { ClipMediaRef, LegacyTimelineItem, LegacyTimelineLayer } from "./legacy-blocks-types";
