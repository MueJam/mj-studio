import type { Context } from "hono";
import { z } from "zod";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { resolveProdIdentity } from "./auth-routes";
import type { HasuraClient } from "./client";
import type { HasuraProdConfig } from "./config";
import {
  GET_PROJECT_QUERY,
  UPDATE_PROJECT_BLOCKS_CAS_MUTATION,
  UPDATE_PROJECT_BLOCKS_INITIAL_CAS_MUTATION,
} from "./queries";

export interface LegacyProjectRowForCas {
  readonly id: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly crated_at: string;
  readonly blocks_json?: unknown;
  readonly book_URL?: string | null;
  readonly user_id?: string;
}

const saveBlocksBodySchema = z.object({
  projectId: z.string().min(1).max(128).optional(),
  expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  blocksJson: z.record(z.unknown()).optional(),
  blocks_json: z.record(z.unknown()).optional(),
});

interface CasUpdateResult {
  readonly update_Voice_Studio_projects: {
    readonly affected_rows: number;
    readonly returning: readonly LegacyProjectRowForCas[];
  };
}

export function readBlocksRevision(blocksJson: unknown): number {
  if (blocksJson === null || typeof blocksJson !== "object" || Array.isArray(blocksJson)) {
    return 0;
  }
  const raw = (blocksJson as Record<string, unknown>).revision;
  if (typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0) return raw;
  return 0;
}

function attachNextRevision(
  payload: Readonly<Record<string, unknown>>,
  nextRevision: number,
): Record<string, unknown> {
  return { ...payload, revision: nextRevision };
}

interface ParsedSaveInput {
  readonly projectId: string;
  readonly expectedRevision: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

async function parseSaveRequest(
  c: Context,
  paramProjectId: string | undefined,
): Promise<ParsedSaveInput | Response> {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return jsonError(400, "invalid_json", "Request body must be valid JSON.");
  }
  const parsed = saveBlocksBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Expected expectedRevision and blocksJson object.");
  }
  const projectId = (paramProjectId ?? parsed.data.projectId ?? "").trim();
  const payload = parsed.data.blocksJson ?? parsed.data.blocks_json;
  if (projectId.length === 0 || payload === undefined) {
    return jsonError(400, "invalid_request", "projectId and blocksJson are required.");
  }
  return { projectId, expectedRevision: parsed.data.expectedRevision, payload };
}

async function buildConflictResponse(
  hasura: HasuraClient,
  token: string,
  userId: string,
  projectId: string,
): Promise<Response> {
  const current = await hasura.userGraphql<{
    Voice_Studio_projects: readonly LegacyProjectRowForCas[];
  }>(token, GET_PROJECT_QUERY, { id: projectId, userId });
  const existing = current.Voice_Studio_projects[0];
  if (existing === undefined) {
    return jsonError(404, "not_found", "Project not found.");
  }
  return jsonResponse(409, {
    error: {
      code: "TIMELINE_REVISION_CONFLICT",
      message: "Project was updated elsewhere; reload latest snapshot before saving.",
    },
    serverRevision: readBlocksRevision(existing.blocks_json),
    serverBlocksJson: existing.blocks_json ?? null,
  });
}

export async function handleSaveProjectBlocksCas(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  paramProjectId?: string,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  const req = await parseSaveRequest(c, paramProjectId);
  if (req instanceof Response) return req;

  const nextRevision = req.expectedRevision + 1;
  const nextBlocksJson = attachNextRevision(req.payload, nextRevision);
  const isInitial = req.expectedRevision === 0;
  const query = isInitial
    ? UPDATE_PROJECT_BLOCKS_INITIAL_CAS_MUTATION
    : UPDATE_PROJECT_BLOCKS_CAS_MUTATION;
  const variables = isInitial
    ? { id: req.projectId, userId: id.userId, blocksJson: nextBlocksJson }
    : {
        id: req.projectId,
        userId: id.userId,
        expectedRevision: req.expectedRevision,
        blocksJson: nextBlocksJson,
      };

  const result = await hasura.userGraphql<CasUpdateResult>(id.token, query, variables);
  const updated = result.update_Voice_Studio_projects.returning[0];
  if (result.update_Voice_Studio_projects.affected_rows === 0 || updated === undefined) {
    return buildConflictResponse(hasura, id.token, id.userId, req.projectId);
  }
  return jsonResponse(200, {
    ok: true,
    revision: nextRevision,
    blocksJson: nextBlocksJson,
    project: {
      id: updated.id,
      name: updated.name ?? "Untitled Project",
      description: updated.description ?? "",
      createdAt: updated.crated_at,
      updatedAt: updated.crated_at,
      blocksJson: updated.blocks_json ?? nextBlocksJson,
    },
  });
}
