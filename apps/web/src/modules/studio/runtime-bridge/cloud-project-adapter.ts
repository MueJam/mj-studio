import { z } from "zod";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import { createEmptyProject } from "../../../studio-runtime/projects/project-model";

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
  | { readonly kind: "ok"; readonly doc: StudioProjectDocument }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "not_found" }
  | { readonly kind: "corrupt"; readonly message: string }
  | { readonly kind: "offline"; readonly message: string };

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
  // Validate legacy blocksJson syntax for corruption detection; T-069 hydrates the metadata shell
  // while full legacy block-to-timeline decoding lands with the Studio workspace route.
  const blocks = parseBlocksJson(row.blocksJson ?? row.blocks_json);
  if (!blocks.ok) {
    return { kind: "corrupt", message: "Cloud project blocks_json is malformed." };
  }
  const title = (row.title ?? row.name ?? "").trim() || row.id;
  const timestamp = parseTimestampMs(
    row.updatedAt ?? row.createdAt ?? row.created_at ?? row.crated_at,
    nowMs,
  );
  const doc = createEmptyProject(row.id, title, timestamp, row.fpsNum ?? 30, row.fpsDen ?? 1);
  return { kind: "ok", doc };
}

function mapHttpError(status: number): CloudProjectResult {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 404) return { kind: "not_found" };
  return { kind: "offline", message: `API returned HTTP ${status}.` };
}

/**
 * Fetches an owned cloud project through same-origin `/api/projects/:id`.
 * Accepts both greenfield edge-api and legacy Hasura-prod (`name`, `crated_at`, `blocksJson`) shapes.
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
