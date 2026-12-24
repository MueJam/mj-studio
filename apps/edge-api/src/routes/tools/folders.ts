import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { randomUuid } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";
import { parseJsonBody, parsePagination } from "./shared";

export interface ToolFolderRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly createdAtMs: number;
}

export interface ToolProjectSummary {
  readonly id: string;
  readonly ownerId: string;
  readonly title: string;
  readonly folderId: string | null;
  readonly updatedAtMs: number;
}

export interface ToolProjectItemRecord {
  readonly id: string;
  readonly projectId: string;
  readonly ownerId: string;
  readonly kind: string;
  readonly title: string;
  readonly sourceId: string;
  readonly createdAtMs: number;
}

export interface IToolsFolderRepository {
  listFolders(ownerId: string): Promise<readonly ToolFolderRecord[]>;
  createFolder(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly name: string;
    readonly createdAtMs: number;
  }): Promise<ToolFolderRecord>;
  findFolderById(folderId: string): Promise<ToolFolderRecord | null>;
  listProjects(
    ownerId: string,
    opts: { readonly folderId?: string; readonly limit: number; readonly offset: number },
  ): Promise<readonly ToolProjectSummary[]>;
  findProjectById(projectId: string): Promise<ToolProjectSummary | null>;
  assignProjectFolder(
    projectId: string,
    ownerId: string,
    folderId: string | null,
    updatedAtMs: number,
  ): Promise<ToolProjectSummary | null>;
  listProjectItems(projectId: string, ownerId: string): Promise<readonly ToolProjectItemRecord[]>;
}

const CreateFolderSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
  })
  .strict();

const AssignFolderSchema = z
  .object({
    folderId: z.string().uuid().nullable(),
  })
  .strict();

async function handleCreateFolder(
  c: Context<EdgeEnv>,
  repo: IToolsFolderRepository,
  nowFn: () => number,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, CreateFolderSchema);
  if (body instanceof Response) return body;
  const folder = await repo.createFolder({
    id: randomUuid(),
    ownerId,
    name: body.name,
    createdAtMs: nowFn(),
  });
  return jsonResponse(201, { folder });
}

async function handleListProjects(
  c: Context<EdgeEnv>,
  repo: IToolsFolderRepository,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const folderId = c.req.query("folderId");
  if (folderId !== undefined && folderId !== "" && !isUuid(folderId)) {
    return jsonError(400, "invalid_folder_id", "folderId must be a valid UUID.");
  }
  const { limit, offset } = parsePagination(c);
  const projects = await repo.listProjects(ownerId, {
    ...(folderId ? { folderId } : {}),
    limit,
    offset,
  });
  return jsonResponse(200, { projects });
}

async function handleAssignFolder(
  c: Context<EdgeEnv>,
  repo: IToolsFolderRepository,
  nowFn: () => number,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const projectId = c.req.param("projectId") ?? "";
  if (!isUuid(projectId)) return jsonError(400, "invalid_project_id", "Invalid projectId.");
  const body = parseJsonBody(c, AssignFolderSchema);
  if (body instanceof Response) return body;

  const project = await repo.findProjectById(projectId);
  if (project === null) return jsonError(404, "not_found", "Project not found.");
  if (project.ownerId !== ownerId) return jsonError(403, "forbidden", "Access denied.");

  if (body.folderId !== null) {
    const folder = await repo.findFolderById(body.folderId);
    if (folder === null) return jsonError(404, "folder_not_found", "Folder not found.");
    if (folder.ownerId !== ownerId) return jsonError(403, "forbidden", "Access denied.");
  }

  const updated = await repo.assignProjectFolder(projectId, ownerId, body.folderId, nowFn());
  return jsonResponse(200, { project: updated });
}

async function handleProjectItems(
  c: Context<EdgeEnv>,
  repo: IToolsFolderRepository,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const projectId = c.req.param("projectId") ?? "";
  if (!isUuid(projectId)) return jsonError(400, "invalid_project_id", "Invalid projectId.");
  const project = await repo.findProjectById(projectId);
  if (project === null) return jsonError(404, "not_found", "Project not found.");
  if (project.ownerId !== ownerId) return jsonError(403, "forbidden", "Access denied.");
  const items = await repo.listProjectItems(projectId, ownerId);
  return jsonResponse(200, { items });
}

export function registerToolsFolderRoutes(
  app: Hono<EdgeEnv>,
  repo: IToolsFolderRepository,
  nowFn: () => number,
): void {
  app.get("/api/tools/folders", async (c) => {
    const ownerId = getOwnerId(c);
    const folders = await repo.listFolders(ownerId);
    return jsonResponse(200, { folders });
  });
  app.post("/api/tools/folders", (c) => handleCreateFolder(c, repo, nowFn));
  app.get("/api/tools/projects", (c) => handleListProjects(c, repo));
  app.patch("/api/tools/projects/:projectId/folder", (c) => handleAssignFolder(c, repo, nowFn));
  app.get("/api/tools/projects/:projectId/items", (c) => handleProjectItems(c, repo));
}
