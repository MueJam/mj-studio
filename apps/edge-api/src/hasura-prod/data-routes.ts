import type { Context, Hono } from "hono";
import { z } from "zod";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { resolveProdIdentity } from "./auth-routes";
import type { HasuraClient } from "./client";
import type { HasuraProdConfig } from "./config";

const LIST_PROJECTS_QUERY = `
query ListMyStudioProjects($userId: uuid!) {
  Voice_Studio_projects(
    where: { user_id: { _eq: $userId } }
    order_by: { crated_at: desc }
  ) {
    id
    name
    description
    crated_at
    blocks_json
    book_URL
  }
}
`;

const GET_PROJECT_QUERY = `
query GetStudioProject($id: uuid!, $userId: uuid!) {
  Voice_Studio_projects(
    where: { id: { _eq: $id }, user_id: { _eq: $userId } }
    limit: 1
  ) {
    id
    name
    description
    crated_at
    blocks_json
    book_URL
  }
}
`;

const INSERT_PROJECT_MUTATION = `
mutation CreateStudioProject($object: Voice_Studio_projects_insert_input!) {
  insert_Voice_Studio_projects_one(object: $object) {
    id
    name
    description
    crated_at
  }
}
`;

const DELETE_PROJECT_MUTATION = `
mutation DeleteStudioProject($id: uuid!, $userId: uuid!) {
  delete_Voice_Studio_projects(where: { id: { _eq: $id }, user_id: { _eq: $userId } }) {
    affected_rows
  }
}
`;

const SHARED_WALLET_QUERY = `
query GetSharedWallet($userId: uuid!, $period: date!) {
  Voice_Studio_credit_wallets(
    where: { user_id: { _eq: $userId }, period: { _eq: $period } }
    limit: 1
  ) {
    id
    plan
    monthly_credits
    used_credits
    reserved_credits
    period
  }
  Voice_Studio_subscriptions(
    where: { user_id: { _eq: $userId } }
    limit: 1
  ) {
    id
    plan_id
    active
    start_date
    end_date
    remaining_chars
    auto_renew
  }
  libaray_user_wallets(where: { user_id: { _eq: $userId } }, limit: 1) {
    balance_egp
    updated_at
  }
  libaray_referral_codes(where: { user_id: { _eq: $userId } }, limit: 1) {
    code
  }
}
`;

const PAYMENTS_QUERY = `
query ListMyPayments($userId: uuid!) {
  Voice_Studio_payments(
    where: { user_id: { _eq: $userId } }
    order_by: { created_at: desc }
    limit: 100
  ) {
    id
    plan_id
    amount
    currency
    payment_method
    transaction_id
    status
    created_at
  }
}
`;

const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2_000).optional(),
  width: z.number().int().positive().max(7680).optional(),
  height: z.number().int().positive().max(4320).optional(),
  fpsNum: z.number().int().positive().max(240).optional(),
  fpsDen: z.number().int().positive().max(1001).optional(),
});

interface LegacyProjectRow {
  readonly id: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly crated_at: string;
  readonly blocks_json?: unknown;
  readonly book_URL?: string | null;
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

function currentBillingPeriod(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}

interface SharedWalletQueryData {
  readonly Voice_Studio_credit_wallets: readonly {
    plan: string;
    monthly_credits: number;
    used_credits: number;
    reserved_credits: number;
    period: string;
  }[];
  readonly Voice_Studio_subscriptions: readonly Record<string, unknown>[];
  readonly libaray_user_wallets: readonly { balance_egp: number; updated_at: string }[];
  readonly libaray_referral_codes: readonly { code: string }[];
}

function formatSharedWallet(data: SharedWalletQueryData, period: string) {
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
      period: w?.period ?? period,
    },
    subscription: data.Voice_Studio_subscriptions[0] ?? null,
    libraryWallet: data.libaray_user_wallets[0] ?? { balance_egp: 0, updated_at: null },
    referralCode: data.libaray_referral_codes[0]?.code ?? null,
  };
}

async function handleSharedWallet(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const id = await resolveProdIdentity(c, config);
  if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
  const period = currentBillingPeriod();
  try {
    const data = await hasura.userGraphql<SharedWalletQueryData>(id.token, SHARED_WALLET_QUERY, {
      userId: id.userId,
      period,
    });
    return jsonResponse(200, formatSharedWallet(data, period));
  } catch {
    return jsonError(503, "WALLET_UNAVAILABLE", "Wallet backend is currently unavailable.");
  }
}

export function registerHasuraProdDataRoutes(
  app: Hono,
  config: HasuraProdConfig,
  hasura: HasuraClient,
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

  app.get("/api/projects/:projectId", async (c) => {
    const id = await resolveProdIdentity(c, config);
    if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
    const projectId = c.req.param("projectId");
    const data = await hasura.userGraphql<{ Voice_Studio_projects: readonly LegacyProjectRow[] }>(
      id.token,
      GET_PROJECT_QUERY,
      { id: projectId, userId: id.userId },
    );
    const row = data.Voice_Studio_projects[0];
    if (row === undefined) return jsonError(404, "not_found", "Project not found.");
    return jsonResponse(200, { project: mapProject(row) });
  });

  app.post("/api/projects", async (c) => {
    const id = await resolveProdIdentity(c, config);
    if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return jsonError(400, "invalid_json", "Invalid JSON body.");
    }
    const parsed = createProjectSchema.safeParse(raw);
    if (!parsed.success) return jsonError(400, "invalid_request", "Invalid project payload.");
    const name = (parsed.data.title ?? parsed.data.name ?? "").trim();
    if (name.length === 0) return jsonError(400, "invalid_request", "Project title is required.");
    const data = await hasura.userGraphql<{ insert_Voice_Studio_projects_one: LegacyProjectRow }>(
      id.token,
      INSERT_PROJECT_MUTATION,
      {
        object: {
          user_id: id.userId,
          name,
          description: parsed.data.description ?? "",
          crated_at: new Date().toISOString(),
        },
      },
    );
    return jsonResponse(201, { project: mapProject(data.insert_Voice_Studio_projects_one) });
  });

  app.delete("/api/projects/:projectId", async (c) => {
    const id = await resolveProdIdentity(c, config);
    if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
    const projectId = c.req.param("projectId");
    const data = await hasura.userGraphql<{
      delete_Voice_Studio_projects: { affected_rows: number };
    }>(id.token, DELETE_PROJECT_MUTATION, { id: projectId, userId: id.userId });
    if (data.delete_Voice_Studio_projects.affected_rows === 0) {
      return jsonError(404, "not_found", "Project not found.");
    }
    return jsonResponse(200, { deleted: true });
  });

  app.get("/api/user/shared-wallet", (c) => handleSharedWallet(c, config, hasura));

  app.get("/api/user/payments", async (c) => {
    const id = await resolveProdIdentity(c, config);
    if (id === null) return jsonError(401, "unauthorized", "Authentication required.");
    const data = await hasura.userGraphql<{ Voice_Studio_payments: readonly unknown[] }>(
      id.token,
      PAYMENTS_QUERY,
      { userId: id.userId },
    );
    return jsonResponse(200, { payments: data.Voice_Studio_payments });
  });

  app.post("/api/graphql", async (c: Context) => {
    const id = await resolveProdIdentity(c, config);
    const rawBody = await c.req.text();
    if (rawBody.includes("__schema") || rawBody.includes("__type")) {
      return jsonError(403, "introspection_forbidden", "GraphQL introspection is disabled.");
    }
    const upstream = await hasura.rawUserProxy(id?.token ?? null, rawBody);
    const headers = new Headers({
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    });
    return new Response(upstream.body, { status: upstream.status, headers });
  });
}
