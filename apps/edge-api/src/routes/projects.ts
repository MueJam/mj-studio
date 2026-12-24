import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

const createProjectSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    width: z.number().int().min(16).max(8_192).default(1920),
    height: z.number().int().min(16).max(8_192).default(1080),
    fpsNum: z.number().int().min(1).max(240_000).default(30),
    fpsDen: z.number().int().min(1).max(10_000).default(1),
    colorSpace: z.enum(["rec709", "p3_d65", "rec2020_pq", "rec2020_hlg"]).default("rec709"),
    audioSampleRate: z
      .union([z.literal(44100), z.literal(48000), z.literal(88200), z.literal(96000)])
      .default(48000),
  })
  .strict();

const updateProjectSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    width: z.number().int().min(16).max(8_192).optional(),
    height: z.number().int().min(16).max(8_192).optional(),
  })
  .strict();

const appendTxSchema = z
  .object({
    baseRev: z.number().int().nonnegative(),
    txId: z.string().uuid(),
    opsCborBase64: z.string().min(1).max(180_000),
    provenanceJson: z.record(z.unknown()).default({}),
  })
  .strict();

export interface ProjectDto {
  readonly id: string;
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly title: string;
  readonly timelineRev: number;
  readonly width: number;
  readonly height: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly colorSpace: string;
  readonly audioSampleRate: number;
  readonly updatedAt: string;
}

export interface ProjectTxEntryDto {
  readonly rev: number;
  readonly txId: string;
  readonly opsCborBase64: string;
  readonly provenanceJson: Readonly<Record<string, unknown>>;
}

export interface IProjectsRepository {
  listByOwner(ownerId: string): Promise<readonly ProjectDto[]>;
  findByIdForOwner(ownerId: string, projectId: string): Promise<ProjectDto | null>;
  create(ownerId: string, input: z.infer<typeof createProjectSchema>): Promise<ProjectDto>;
  update(
    ownerId: string,
    projectId: string,
    input: z.infer<typeof updateProjectSchema>,
  ): Promise<ProjectDto | null>;
  remove(ownerId: string, projectId: string): Promise<boolean>;
  listTxSince(
    ownerId: string,
    projectId: string,
    sinceRev: number,
  ): Promise<readonly ProjectTxEntryDto[] | null>;
  appendTxAtomic(
    ownerId: string,
    projectId: string,
    input: z.infer<typeof appendTxSchema>,
  ): Promise<
    | { readonly ok: true; readonly rev: number }
    | { readonly ok: false; readonly reason: "not_found" }
    | {
        readonly ok: false;
        readonly reason: "conflict";
        readonly currentRev: number;
        readonly missing: readonly ProjectTxEntryDto[];
      }
  >;
}

function parseJson<T>(
  c: Context<EdgeEnv>,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | Response {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Request body is invalid.");
}

export function registerProjectsRoutes(app: Hono<EdgeEnv>, repo: IProjectsRepository): void {
  app.get("/api/projects", async (c) => {
    return jsonResponse(200, { projects: await repo.listByOwner(getOwnerId(c)) });
  });
  app.post("/api/projects", async (c) => {
    const body = parseJson(c, createProjectSchema);
    if (body instanceof Response) return body;
    return jsonResponse(201, { project: await repo.create(getOwnerId(c), body) });
  });
  app.get("/api/projects/:id", async (c) => {
    const id = c.req.param("id") ?? "";
    if (!isUuid(id)) return jsonError(404, "not_found", "Project not found.");
    const project = await repo.findByIdForOwner(getOwnerId(c), id);
    return project === null
      ? jsonError(404, "not_found", "Project not found.")
      : jsonResponse(200, { project });
  });
  app.patch("/api/projects/:id", async (c) => {
    const id = c.req.param("id") ?? "";
    if (!isUuid(id)) return jsonError(404, "not_found", "Project not found.");
    const body = parseJson(c, updateProjectSchema);
    if (body instanceof Response) return body;
    const updated = await repo.update(getOwnerId(c), id, body);
    return updated === null
      ? jsonError(404, "not_found", "Project not found.")
      : jsonResponse(200, { project: updated });
  });
  app.delete("/api/projects/:id", async (c) => {
    const id = c.req.param("id") ?? "";
    if (!isUuid(id)) return jsonError(404, "not_found", "Project not found.");
    const ok = await repo.remove(getOwnerId(c), id);
    return ok
      ? jsonResponse(200, { deleted: true, id })
      : jsonError(404, "not_found", "Project not found.");
  });
  app.get("/api/projects/:id/sync", async (c) => {
    const id = c.req.param("id") ?? "";
    if (!isUuid(id)) return jsonError(404, "not_found", "Project not found.");
    const since = Number(c.req.query("sinceRev") ?? "0");
    const sinceRev = Number.isSafeInteger(since) && since >= 0 ? since : 0;
    const entries = await repo.listTxSince(getOwnerId(c), id, sinceRev);
    return entries === null
      ? jsonError(404, "not_found", "Project not found.")
      : jsonResponse(200, { entries });
  });
  app.post("/api/projects/:id/tx-log", async (c) => {
    const id = c.req.param("id") ?? "";
    if (!isUuid(id)) return jsonError(404, "not_found", "Project not found.");
    const body = parseJson(c, appendTxSchema);
    if (body instanceof Response) return body;
    const result = await repo.appendTxAtomic(getOwnerId(c), id, body);
    if (result.ok) return jsonResponse(201, { rev: result.rev });
    if (result.reason === "not_found") return jsonError(404, "not_found", "Project not found.");
    return jsonResponse(409, {
      error: { code: "revision_conflict", message: "Project revision is stale." },
      currentRev: result.currentRev,
      missing: result.missing,
    });
  });
}
