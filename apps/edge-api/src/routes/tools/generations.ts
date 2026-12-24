import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { randomUuid } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";
import type { IToolsFolderRepository } from "./folders";
import { parseJsonBody, parsePagination } from "./shared";

export type ToolGenerationKind = "script" | "image" | "video" | "audio" | "sfx" | "caption";

export interface ToolGenerationRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly kind: ToolGenerationKind;
  readonly title: string;
  readonly prompt: string;
  readonly outputJson: Readonly<Record<string, unknown>>;
  readonly projectId: string | null;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface IToolsGenerationRepository {
  listForOwner(
    ownerId: string,
    opts: { readonly kind?: ToolGenerationKind; readonly limit: number; readonly offset: number },
  ): Promise<readonly ToolGenerationRecord[]>;
  findById(id: string): Promise<ToolGenerationRecord | null>;
  create(record: ToolGenerationRecord): Promise<ToolGenerationRecord>;
  updateForOwner(
    id: string,
    ownerId: string,
    patch: {
      readonly title?: string;
      readonly projectId?: string | null;
      readonly outputJson?: Readonly<Record<string, unknown>>;
      readonly updatedAtMs: number;
    },
  ): Promise<ToolGenerationRecord | null>;
  deleteForOwner(id: string, ownerId: string): Promise<boolean>;
}

const KINDS = ["script", "image", "video", "audio", "sfx", "caption"] as const;

const CreateGenerationSchema = z
  .object({
    kind: z.enum(KINDS),
    title: z.string().trim().min(1).max(160),
    prompt: z.string().trim().min(1).max(4_000),
    outputJson: z.record(z.unknown()).default({}),
    projectId: z.string().uuid().nullable().default(null),
  })
  .strict();

const UpdateGenerationSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    projectId: z.string().uuid().nullable().optional(),
    outputJson: z.record(z.unknown()).optional(),
  })
  .strict();

async function handleList(
  c: Context<EdgeEnv>,
  repo: IToolsGenerationRepository,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const rawKind = c.req.query("kind");
  const validKind =
    rawKind !== undefined && KINDS.includes(rawKind as ToolGenerationKind)
      ? (rawKind as ToolGenerationKind)
      : undefined;
  if (rawKind !== undefined && validKind === undefined) {
    return jsonError(400, "invalid_kind", "Unsupported generation kind.");
  }
  const { limit, offset } = parsePagination(c);
  const generations = await repo.listForOwner(ownerId, {
    ...(validKind !== undefined ? { kind: validKind } : {}),
    limit,
    offset,
  });
  return jsonResponse(200, { generations });
}

async function assertProjectOwned(
  foldersRepo: IToolsFolderRepository,
  projectId: string | null | undefined,
  ownerId: string,
): Promise<Response | null> {
  if (projectId === null || projectId === undefined) return null;
  const project = await foldersRepo.findProjectById(projectId);
  if (project === null || project.ownerId !== ownerId) {
    return jsonError(404, "project_not_found", "Project not found.");
  }
  return null;
}

async function handleCreate(
  c: Context<EdgeEnv>,
  repo: IToolsGenerationRepository,
  foldersRepo: IToolsFolderRepository,
  nowFn: () => number,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, CreateGenerationSchema);
  if (body instanceof Response) return body;
  const projectErr = await assertProjectOwned(foldersRepo, body.projectId, ownerId);
  if (projectErr !== null) return projectErr;
  const now = nowFn();
  const generation = await repo.create({
    id: randomUuid(),
    ownerId,
    kind: body.kind,
    title: body.title,
    prompt: body.prompt,
    outputJson: body.outputJson,
    projectId: body.projectId,
    createdAtMs: now,
    updatedAtMs: now,
  });
  return jsonResponse(201, { generation });
}

async function findOwnedGeneration(
  c: Context<EdgeEnv>,
  repo: IToolsGenerationRepository,
): Promise<ToolGenerationRecord | Response> {
  const ownerId = getOwnerId(c);
  const id = c.req.param("id") ?? "";
  if (!isUuid(id)) return jsonError(400, "invalid_id", "Invalid generation id.");
  const existing = await repo.findById(id);
  if (existing === null) return jsonError(404, "not_found", "Generation not found.");
  if (existing.ownerId !== ownerId) return jsonError(403, "forbidden", "Access denied.");
  return existing;
}

async function handleUpdate(
  c: Context<EdgeEnv>,
  repo: IToolsGenerationRepository,
  foldersRepo: IToolsFolderRepository,
  nowFn: () => number,
): Promise<Response> {
  const existing = await findOwnedGeneration(c, repo);
  if (existing instanceof Response) return existing;
  const body = parseJsonBody(c, UpdateGenerationSchema);
  if (body instanceof Response) return body;
  const projectErr = await assertProjectOwned(foldersRepo, body.projectId, existing.ownerId);
  if (projectErr !== null) return projectErr;
  const updated = await repo.updateForOwner(existing.id, existing.ownerId, {
    ...(body.title !== undefined ? { title: body.title } : {}),
    ...(body.projectId !== undefined ? { projectId: body.projectId } : {}),
    ...(body.outputJson !== undefined ? { outputJson: body.outputJson } : {}),
    updatedAtMs: nowFn(),
  });
  return jsonResponse(200, { generation: updated });
}

async function handleDelete(
  c: Context<EdgeEnv>,
  repo: IToolsGenerationRepository,
): Promise<Response> {
  const existing = await findOwnedGeneration(c, repo);
  if (existing instanceof Response) return existing;
  await repo.deleteForOwner(existing.id, existing.ownerId);
  return jsonResponse(200, { deleted: true, id: existing.id });
}

export function registerToolsGenerationRoutes(
  app: Hono<EdgeEnv>,
  repo: IToolsGenerationRepository,
  foldersRepo: IToolsFolderRepository,
  nowFn: () => number,
): void {
  app.get("/api/tools/generations", (c) => handleList(c, repo));
  app.post("/api/tools/generations", (c) => handleCreate(c, repo, foldersRepo, nowFn));
  app.get("/api/tools/generations/:id", async (c) => {
    const res = await findOwnedGeneration(c, repo);
    return res instanceof Response ? res : jsonResponse(200, { generation: res });
  });
  app.patch("/api/tools/generations/:id", (c) => handleUpdate(c, repo, foldersRepo, nowFn));
  app.delete("/api/tools/generations/:id", (c) => handleDelete(c, repo));
}
