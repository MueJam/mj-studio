import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  type CreativePlan,
  CreativePlanRequestSchema,
  CreativePlanSchema,
  computeRequestFingerprint,
  type IAssetSlotResolver,
  type ICreativeBrainPlanner,
  normalizeCreativePlan,
  resolvePlanAssets,
} from "../../../../../packages/ai/src/director/index";
import { utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DEFAULT_CREATIVE_PLAN_CREDITS = 5;

export type CreativePlanRequestStatus = "running" | "completed" | "failed";

export interface CreativePlanRequestRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
  readonly projectId: string | null;
  readonly status: CreativePlanRequestStatus;
  readonly revisionNumber: number;
  readonly isExplicitRegeneration: boolean;
  readonly planJson: CreativePlan | null;
  readonly validationJson: Readonly<Record<string, unknown>> | null;
  readonly telemetryJson: Readonly<Record<string, unknown>> | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly completedAtMs: number | null;
}

/** Persistent tenant-scoped idempotency cache mirroring `creative_plan_requests`. */
export interface ICreativePlanRequestRepo {
  findByOwnerAndIdempotencyKey(
    ownerId: string,
    idempotencyKey: string,
  ): Promise<CreativePlanRequestRecord | null>;
  createRunning(input: {
    readonly ownerId: string;
    readonly idempotencyKey: string;
    readonly requestFingerprint: string;
    readonly projectId: string | null;
    readonly isExplicitRegeneration: boolean;
  }): Promise<CreativePlanRequestRecord | "conflict">;
  markCompleted(
    ownerId: string,
    id: string,
    plan: CreativePlan,
    telemetryJson: Readonly<Record<string, unknown>>,
  ): Promise<CreativePlanRequestRecord | null>;
  markFailed(ownerId: string, id: string, errorCode: string, errorMessage: string): Promise<void>;
}

export interface CreativeBrainRouteDeps {
  readonly planner: ICreativeBrainPlanner;
  readonly resolver: IAssetSlotResolver;
  readonly planRepo: ICreativePlanRequestRepo;
  readonly sql: ILedgerSqlExecutor;
  readonly creditCostPerPlan?: number;
  readonly compilePlan?: (
    plan: CreativePlan,
    options: {
      readonly bundleId?: string;
      readonly baseRev?: number;
      readonly mode?: "dry_run" | "propose";
    },
  ) => unknown;
}

const ResolveAssetsBodySchema = z.object({ plan: CreativePlanSchema }).strict();

const CompileBodySchema = z
  .object({
    plan: CreativePlanSchema,
    bundleId: z.string().trim().min(1).max(128).optional(),
    baseRev: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    mode: z.enum(["dry_run", "propose"]).optional(),
  })
  .strict();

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
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Creative Brain request payload is invalid.");
  }
  return parsed.data;
}

function checkExistingIdempotentPlan(
  existing: CreativePlanRequestRecord,
  fingerprint: string,
  isExplicitRegeneration: boolean,
): Response | null {
  if (existing.requestFingerprint !== fingerprint && !isExplicitRegeneration) {
    return jsonError(
      409,
      "idempotency_key_conflict",
      "Idempotency key was already used with a different request payload.",
    );
  }
  if (existing.status === "running") {
    return jsonError(409, "plan_in_progress", "A plan request with this key is already running.");
  }
  if (existing.status === "completed" && existing.planJson !== null && !isExplicitRegeneration) {
    return jsonResponse(200, {
      requestId: existing.id,
      idempotencyKey: existing.idempotencyKey,
      requestFingerprint: existing.requestFingerprint,
      revisionNumber: existing.revisionNumber,
      idempotentReplay: true,
      plan: existing.planJson,
    });
  }
  return null;
}

async function handleCreatePlan(
  c: Context<EdgeEnv>,
  deps: CreativeBrainRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, CreativePlanRequestSchema);
  if (parsed instanceof Response) return parsed;

  const headerKey = c.req.header("idempotency-key")?.trim();
  const fingerprint = computeRequestFingerprint(parsed);
  const idempotencyKey = parsed.idempotencyKey ?? headerKey ?? `fp:${fingerprint.slice(0, 32)}`;

  const existing = await deps.planRepo.findByOwnerAndIdempotencyKey(ownerId, idempotencyKey);
  if (existing !== null) {
    const cached = checkExistingIdempotentPlan(
      existing,
      fingerprint,
      parsed.isExplicitRegeneration,
    );
    if (cached !== null) return cached;
  }

  // B2 fix: claim the running slot FIRST so concurrent losers never touch the winner's credit hold.
  const claimed = await deps.planRepo.createRunning({
    ownerId,
    idempotencyKey,
    requestFingerprint: fingerprint,
    projectId: parsed.projectId ?? null,
    isExplicitRegeneration: parsed.isExplicitRegeneration,
  });
  if (claimed === "conflict") {
    return jsonError(409, "plan_in_progress", "Concurrent plan request is already running.");
  }

  const creditCost = deps.creditCostPerPlan ?? DEFAULT_CREATIVE_PLAN_CREDITS;
  const reservationJobId = `creative-plan:${claimed.id}:rev:${claimed.revisionNumber}`;
  const reservation = await reserveCredits(deps.sql, {
    userId: ownerId,
    jobId: reservationJobId,
    credits: creditCost,
  });
  if (!reservation.ok) {
    await deps.planRepo.markFailed(
      ownerId,
      claimed.id,
      "insufficient_credits",
      "Insufficient credits for Creative Brain plan.",
    );
    return jsonError(402, "insufficient_credits", "Insufficient credits for Creative Brain plan.");
  }

  return executeAndSettlePlan(deps, ownerId, claimed, reservationJobId, creditCost, parsed);
}

async function executeAndSettlePlan(
  deps: CreativeBrainRouteDeps,
  ownerId: string,
  record: CreativePlanRequestRecord,
  reservationJobId: string,
  creditCost: number,
  parsed: z.infer<typeof CreativePlanRequestSchema>,
): Promise<Response> {
  let plan: CreativePlan;
  try {
    const draft = await deps.planner.plan(parsed);
    plan = normalizeCreativePlan(draft);
  } catch (err) {
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId: reservationJobId,
      action: "release",
    });
    const message = err instanceof Error ? err.message : "Planner execution failed.";
    await deps.planRepo.markFailed(ownerId, record.id, "planner_failed", message);
    return jsonError(502, "planner_failed", "Creative Brain planner failed to generate a plan.");
  }

  // M2 fix: persist completed plan BEFORE settling credits so DB failures release instead of charging.
  let completed: CreativePlanRequestRecord | null;
  try {
    completed = await deps.planRepo.markCompleted(ownerId, record.id, plan, {
      sceneCount: plan.scenes.length,
      creditsCharged: creditCost,
    });
  } catch (err) {
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId: reservationJobId,
      action: "release",
    });
    const message = err instanceof Error ? err.message : "Failed to persist completed plan.";
    await deps.planRepo.markFailed(ownerId, record.id, "plan_persist_failed", message);
    return jsonError(500, "plan_persist_failed", "Failed to persist Creative Brain plan.");
  }

  try {
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId: reservationJobId,
      action: "settle",
      actualCredits: creditCost,
    });
  } catch {
    return jsonError(
      500,
      "credit_settlement_failed",
      "Plan saved, but credit settlement failed and requires reconciliation.",
    );
  }

  return jsonResponse(200, {
    requestId: completed?.id ?? record.id,
    idempotencyKey: record.idempotencyKey,
    requestFingerprint: record.requestFingerprint,
    revisionNumber: completed?.revisionNumber ?? record.revisionNumber,
    idempotentReplay: false,
    plan,
  });
}

async function handleResolveAssets(
  c: Context<EdgeEnv>,
  deps: CreativeBrainRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, ResolveAssetsBodySchema);
  if (parsed instanceof Response) return parsed;
  try {
    const resolved = await resolvePlanAssets(ownerId, parsed.plan, deps.resolver);
    return jsonResponse(200, resolved);
  } catch {
    return jsonError(502, "asset_resolution_failed", "Failed to resolve plan asset slots.");
  }
}

async function handleCompilePlan(
  c: Context<EdgeEnv>,
  deps: CreativeBrainRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const parsed = parseJson(c, CompileBodySchema);
  if (parsed instanceof Response) return parsed;
  if (deps.compilePlan === undefined) {
    return jsonError(503, "compiler_unavailable", "Plan compiler is not configured.");
  }
  try {
    const compiled = deps.compilePlan(parsed.plan, {
      ...(parsed.bundleId !== undefined ? { bundleId: parsed.bundleId } : {}),
      ...(parsed.baseRev !== undefined ? { baseRev: parsed.baseRev } : {}),
      ...(parsed.mode !== undefined ? { mode: parsed.mode } : {}),
    });
    return jsonResponse(200, compiled);
  } catch {
    return jsonError(400, "compile_failed", "Creative plan could not be compiled.");
  }
}

/** Register the 3 Creative Brain endpoints with tenant-scoped idempotency & billing safety. */
export function registerCreativeBrainRoutes(
  app: Hono<EdgeEnv>,
  deps: CreativeBrainRouteDeps,
): void {
  app.post("/api/ai/creative-brain/plan", (c) => handleCreatePlan(c, deps));
  app.post("/api/ai/creative-brain/resolve-assets", (c) => handleResolveAssets(c, deps));
  app.post("/api/ai/creative-brain/compile", (c) => handleCompilePlan(c, deps));
}
