import type { Context, Hono } from "hono";
import { z } from "zod";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import type { IObjectStorageAdapter } from "../routes/media/wasabi-adapter";
import { resolveProdIdentity } from "./auth-routes";
import { handleSaveProjectBlocksCas } from "./blocks-cas";
import type { HasuraClient } from "./client";
import type { HasuraProdConfig } from "./config";
import { buildClearTokenCookieHeader } from "./jwt";
import {
  DELETE_ASSET_MUTATION,
  DELETE_PROJECT_AND_RELATIONS_MUTATION,
  GET_ASSET_PROJECT_QUERY,
  GET_PROJECT_ASSETS_QUERY,
  GET_PROJECT_QUERY,
  GET_SHARED_WALLET_QUERY,
  GET_USER_USAGE_QUERY,
  INSERT_ASSET_MUTATION,
  INSERT_PROJECT_MUTATION,
  LIST_PROJECTS_QUERY,
  UPDATE_PROJECT_MUTATION,
} from "./queries";
import { registerLegacyWasabiKeyProxy } from "./wasabi-key-proxy";

const INTROSPECTION_REGEX = /\b__(?:schema|type)\b/;

const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2_000).optional(),
});

const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2_000).optional(),
});

const insertAssetSchema = z.object({
  image_url: z.unknown().optional(),
  video_url: z.unknown().optional(),
  voice_url: z.unknown().optional(),
});

interface LegacyProjectRow {
  readonly id: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly crated_at: string;
  readonly blocks_json?: unknown;
  readonly book_URL?: string | null;
  readonly user_id?: string;
}

interface SharedWalletQueryData {
  readonly libaray_user_wallets_by_pk: { balance_egp: number; updated_at: string } | null;
  readonly libaray_wallet_transactions: readonly Record<string, unknown>[];
  readonly libaray_referral_codes_by_pk: { code: string } | null;
  readonly libaray_referrals: readonly Record<string, unknown>[];
  readonly Voice_Studio_credit_wallets: readonly {
    id: string;
    period: string;
    plan: string;
    monthly_credits: number;
    used_credits: number;
    reserved_credits: number;
  }[];
  readonly Voice_Studio_payments: readonly Record<string, unknown>[];
}

function mapProject(row: LegacyProjectRow) {
  return {
    id: row.id,
    title: row.name ?? "Untitled Project",
    name: row.name ?? "Untitled Project",
    description: row.description ?? "",
    width: 1920,
    height: 1080,
    fpsNum: 30,
    fpsDen: 1,
    updatedAt: row.crated_at,
    createdAt: row.crated_at,
    blocksJson: row.blocks_json ?? null,
    bookUrl: row.book_URL ?? null,
  };
}

function formatSharedWallet(data: SharedWalletQueryData) {
  const w = data.Voice_Studio_credit_wallets[0];
  const remainingCredits =
    w !== undefined ? Math.max(0, w.monthly_credits - w.used_credits - w.reserved_credits) : 0;
  return {
    credits: {
      plan: w?.plan ?? "free",
      monthlyCredits: w?.monthly_credits ?? 0,
      usedCredits: w?.used_credits ?? 0,
      reservedCredits: w?.reserved_credits ?? 0,
      remainingCredits,
      period: w?.period ?? null,
    },
    libraryWallet: data.libaray_user_wallets_by_pk ?? { balance_egp: 0, updated_at: null },
    libraryTransactions: data.libaray_wallet_transactions,
    referralCode: data.libaray_referral_codes_by_pk?.code ?? null,
    referrals: data.libaray_referrals,
    payments: data.Voice_Studio_payments,
  };
}

async function verifyProjectOwner(
  hasura: HasuraClient,
  userJwt: string,
  projectId: string,
  userId: string,
): Promise<LegacyProjectRow | null> {
  const data = await hasura.userGraphql<{ Voice_Studio_projects: readonly LegacyProjectRow[] }>(
    userJwt,
    GET_PROJECT_QUERY,
    { id: projectId, userId },
  );
  return data.Voice_Studio_projects[0] ?? null;
}

function mapCreateProjectError(err: unknown): Response {
  if (err instanceof Error && err.message.includes("PROJECT_LIMIT_REACHED")) {
    return jsonError(403, "PROJECT_LIMIT_REACHED", "You have reached your plan project limit.");
  }
  return jsonError(502, "create_failed", "Could not create project.");
}

async function handleCreateProject(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  const parsed = createProjectSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid_request", "Invalid project payload.");
  const projectName = (parsed.data.title ?? parsed.data.name ?? "").trim();
  if (projectName.length === 0) {
    return jsonError(400, "invalid_request", "Project title is required.");
  }
  try {
    const data = await hasura.userGraphql<{
      insert_Voice_Studio_projects: { returning: readonly LegacyProjectRow[] };
    }>(id.token, INSERT_PROJECT_MUTATION, {
      desc: parsed.data.description ?? "",
      projectName,
      createdAt: new Date().toISOString(),
      userId: id.userId,
    });
    const created = data.insert_Voice_Studio_projects.returning[0];
    return created !== undefined
      ? jsonResponse(201, { project: mapProject(created) })
      : jsonError(502, "create_failed", "Project creation failed.");
  } catch (err) {
    return mapCreateProjectError(err);
  }
}

async function handleDeleteProject(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  projectId: string,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  if (!projectId) return jsonError(400, "invalid_request", "projectId is required.");
  const owned = await verifyProjectOwner(hasura, id.token, projectId, id.userId);
  if (owned === null) return jsonError(404, "not_found", "Project not found.");
  await hasura.adminGraphql(DELETE_PROJECT_AND_RELATIONS_MUTATION, { id: projectId });
  return jsonResponse(200, { deleted: true, id: projectId });
}

async function handleUpdateProject(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  const projectId = c.req.param("projectId") ?? "";
  const owned = await verifyProjectOwner(hasura, id.token, projectId, id.userId);
  if (owned === null) return jsonError(404, "not_found", "Project not found.");
  const parsed = updateProjectSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid_request", "Invalid project update.");
  const name = (parsed.data.title ?? parsed.data.name ?? owned.name ?? "").trim();
  const description = parsed.data.description ?? owned.description ?? "";
  const updated = await hasura.userGraphql<{
    update_Voice_Studio_projects_by_pk: LegacyProjectRow;
  }>(id.token, UPDATE_PROJECT_MUTATION, { id: projectId, name, description });
  return jsonResponse(200, { project: mapProject(updated.update_Voice_Studio_projects_by_pk) });
}

async function handleSharedWallet(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  try {
    const data = await hasura.adminGraphql<SharedWalletQueryData>(GET_SHARED_WALLET_QUERY, {
      userId: id.userId,
    });
    return jsonResponse(200, formatSharedWallet(data));
  } catch {
    return jsonError(503, "WALLET_UNAVAILABLE", "Wallet backend is currently unavailable.");
  }
}

async function handleInsertAsset(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  const projectId = c.req.param("projectId") ?? "";
  if ((await verifyProjectOwner(hasura, id.token, projectId, id.userId)) === null) {
    return jsonError(404, "not_found", "Project not found.");
  }
  const parsed = insertAssetSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid_request", "Invalid asset payload.");
  const data = await hasura.userGraphql<{
    insert_Voice_Studio_Asset: { returning: readonly unknown[] };
  }>(id.token, INSERT_ASSET_MUTATION, {
    project_id: projectId,
    image_url: parsed.data.image_url ?? null,
    video_url: parsed.data.video_url ?? null,
    voice_url: parsed.data.voice_url ?? null,
  });
  return jsonResponse(201, { asset: data.insert_Voice_Studio_Asset.returning[0] ?? null });
}

async function handleDeleteAsset(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  const assetId = c.req.param("assetId") ?? "";
  const lookup = await hasura.adminGraphql<{
    Voice_Studio_Asset_by_pk: { id: string; project_id: string } | null;
  }>(GET_ASSET_PROJECT_QUERY, { id: assetId });
  const asset = lookup.Voice_Studio_Asset_by_pk;
  if (asset === null) return jsonError(404, "not_found", "Asset not found.");
  if ((await verifyProjectOwner(hasura, id.token, asset.project_id, id.userId)) === null) {
    return jsonError(404, "not_found", "Asset not found.");
  }
  await hasura.adminGraphql(DELETE_ASSET_MUTATION, { id: assetId });
  return jsonResponse(200, { deleted: true, id: assetId });
}

async function handleGraphqlProxy(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  const rawBody = await c.req.text();
  if (INTROSPECTION_REGEX.test(rawBody)) {
    return jsonError(403, "introspection_forbidden", "GraphQL introspection is disabled.");
  }
  const upstream = await hasura.rawUserProxy(id?.token ?? null, rawBody);
  const bodyText = await upstream.text();
  const headers = new Headers({
    "content-type": upstream.headers.get("content-type") ?? "application/json",
    "cache-control": "no-store",
  });
  if (bodyText.includes("JWTExpired") || bodyText.includes('"invalid-jwt"')) {
    headers.set("set-cookie", buildClearTokenCookieHeader(config.isProduction));
    return new Response(bodyText, { status: 401, headers });
  }
  return new Response(bodyText, { status: upstream.status, headers });
}

async function handleListProjectAssets(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  const projectId = c.req.param("projectId") ?? "";
  if ((await verifyProjectOwner(hasura, id.token, projectId, id.userId)) === null) {
    return jsonError(404, "not_found", "Project not found.");
  }
  const data = await hasura.userGraphql<{ Voice_Studio_Asset: readonly unknown[] }>(
    id.token,
    GET_PROJECT_ASSETS_QUERY,
    { projectId },
  );
  return jsonResponse(200, { assets: data.Voice_Studio_Asset });
}

export function registerHasuraProdDataRoutes(
  app: Hono,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  storage: IObjectStorageAdapter | null = null,
): void {
  app.get("/api/health", async (_c) => {
    const ok = await hasura.ping();
    return jsonResponse(ok ? 200 : 503, {
      status: ok ? "ok" : "degraded",
      mode: "hasura-production",
      checks: { hasura: ok ? "ok" : "unreachable" },
    });
  });
  app.get("/api/projects", async (c) => {
    const id = await resolveProdIdentity(c, config);
    if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
    const data = await hasura.userGraphql<{ Voice_Studio_projects: readonly LegacyProjectRow[] }>(
      id.token,
      LIST_PROJECTS_QUERY,
      { userId: id.userId },
    );
    return jsonResponse(200, { projects: data.Voice_Studio_projects.map(mapProject) });
  });
  app.get("/api/user/usage", async (c) => {
    const id = await resolveProdIdentity(c, config);
    if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
    const data = await hasura.userGraphql<{
      Voice_Studio_projects_aggregate: { aggregate: { count: number } };
    }>(id.token, GET_USER_USAGE_QUERY, { userId: id.userId });
    return jsonResponse(200, {
      projectCount: data.Voice_Studio_projects_aggregate.aggregate.count,
    });
  });
  app.get("/api/projects/:projectId", async (c) => {
    const id = await resolveProdIdentity(c, config);
    if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
    const row = await verifyProjectOwner(hasura, id.token, c.req.param("projectId"), id.userId);
    if (row === null) return jsonError(404, "not_found", "Project not found.");
    return jsonResponse(200, { project: mapProject(row) });
  });
  app.post("/api/projects", (c) => handleCreateProject(c, config, hasura));
  app.patch("/api/projects/:projectId", (c) => handleUpdateProject(c, config, hasura));
  app.patch("/api/projects/:projectId/blocks", (c) =>
    handleSaveProjectBlocksCas(c, config, hasura, c.req.param("projectId")),
  );
  app.post("/api/project/save-timeline", (c) => handleSaveProjectBlocksCas(c, config, hasura));
  app.delete("/api/projects", (c) =>
    handleDeleteProject(c, config, hasura, c.req.query("projectId") ?? ""),
  );
  app.delete("/api/projects/:projectId", (c) =>
    handleDeleteProject(c, config, hasura, c.req.param("projectId")),
  );
  app.get("/api/projects/:projectId/assets", (c) => handleListProjectAssets(c, config, hasura));
  app.post("/api/projects/:projectId/assets", (c) => handleInsertAsset(c, config, hasura));
  app.delete("/api/projects/:projectId/assets/:assetId", (c) =>
    handleDeleteAsset(c, config, hasura),
  );
  app.get("/api/user/shared-wallet", (c) => handleSharedWallet(c, config, hasura));
  app.get("/api/user/payments", (c) => handleSharedWallet(c, config, hasura));
  app.post("/api/graphql", (c) => handleGraphqlProxy(c, config, hasura));
  registerLegacyWasabiKeyProxy(app, config, hasura, storage);
}
