import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DIRECTOR_JOB_STATUSES = [
  "queued",
  "running",
  "waiting_provider",
  "saving",
  "completed",
  "partial",
  "failed",
  "cancel_requested",
  "cancelled",
] as const;

export type DirectorJobStatus = (typeof DIRECTOR_JOB_STATUSES)[number];
export type DirectorJobType = "ai_director" | "studio_director" | "tool_job";

const TERMINAL_STATUSES: ReadonlySet<DirectorJobStatus> = new Set([
  "completed",
  "partial",
  "failed",
  "cancelled",
]);

const RETRYABLE_STATUSES: ReadonlySet<DirectorJobStatus> = new Set(["failed", "cancelled"]);

export interface DirectorJobRecord {
  readonly id: string;
  readonly projectId: string;
  readonly ownerId: string;
  readonly jobType: DirectorJobType;
  readonly status: DirectorJobStatus;
  readonly stage: string;
  readonly progressPct: number;
  readonly prompt: string;
  readonly configJson: Readonly<Record<string, unknown>>;
  readonly resultJson: Readonly<Record<string, unknown>> | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly reservedCredits: number;
  readonly reservationKey: string | null;
  readonly attempt: number;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly completedAtMs: number | null;
}

export interface IDirectorJobsRepo {
  listByOwner(
    ownerId: string,
    filter?: { readonly projectId?: string; readonly status?: DirectorJobStatus },
  ): Promise<readonly DirectorJobRecord[]>;
  findByIdForOwner(ownerId: string, jobId: string): Promise<DirectorJobRecord | null>;
  create(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly jobType: DirectorJobType;
    readonly prompt: string;
    readonly configJson: Readonly<Record<string, unknown>>;
    readonly reservedCredits: number;
    readonly reservationKey: string | null;
    readonly attempt: number;
  }): Promise<DirectorJobRecord>;
  updateForOwner(
    ownerId: string,
    jobId: string,
    patch: {
      readonly prompt?: string;
      readonly stage?: string;
      readonly progressPct?: number;
      readonly configJson?: Readonly<Record<string, unknown>>;
      readonly status?: DirectorJobStatus;
      readonly errorCode?: string | null;
      readonly errorMessage?: string | null;
      readonly reservedCredits?: number;
      readonly reservationKey?: string | null;
      readonly attempt?: number;
    },
  ): Promise<DirectorJobRecord | null>;
  deleteForOwner(ownerId: string, jobId: string): Promise<boolean>;
}

export interface DirectorJobsRouteDeps {
  readonly jobsRepo: IDirectorJobsRepo;
  readonly sql: ILedgerSqlExecutor;
  readonly defaultJobCredits?: number;
}

const CreateJobSchema = z
  .object({
    projectId: z.string().uuid(),
    jobType: z.enum(["ai_director", "studio_director", "tool_job"]).default("ai_director"),
    prompt: z.string().trim().min(1).max(4_000),
    configJson: z.record(z.unknown()).default({}),
    creditEstimate: z.number().int().min(0).max(1_000).optional(),
  })
  .strict();

const PatchJobSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4_000).optional(),
    stage: z.string().trim().min(1).max(64).optional(),
    progressPct: z.number().int().min(0).max(100).optional(),
    configJson: z.record(z.unknown()).optional(),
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
    return jsonError(400, "invalid_request", "Director job payload is invalid.");
  }
  return parsed.data;
}

function getValidJobId(c: Context<EdgeEnv>): string | Response {
  const jobId = c.req.param("jobId") ?? "";
  if (!isUuid(jobId)) {
    return jsonError(400, "invalid_job_id", "Job ID must be a valid UUID.");
  }
  return jobId;
}

async function handleListJobs(c: Context<EdgeEnv>, deps: DirectorJobsRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const projectId = c.req.query("projectId");
  const rawStatus = c.req.query("status");
  if (projectId !== undefined && !isUuid(projectId)) {
    return jsonError(400, "invalid_project_id", "projectId must be a valid UUID.");
  }
  if (
    rawStatus !== undefined &&
    !(DIRECTOR_JOB_STATUSES as readonly string[]).includes(rawStatus)
  ) {
    return jsonError(400, "invalid_status", "Unknown director job status filter.");
  }
  const jobs = await deps.jobsRepo.listByOwner(ownerId, {
    ...(projectId !== undefined ? { projectId } : {}),
    ...(rawStatus !== undefined ? { status: rawStatus as DirectorJobStatus } : {}),
  });
  return jsonResponse(200, { jobs });
}

async function releaseIfReserved(
  sql: ILedgerSqlExecutor,
  ownerId: string,
  reservationKey: string | null,
): Promise<void> {
  if (reservationKey !== null) {
    await settleOrReleaseCredits(sql, {
      userId: ownerId,
      jobId: reservationKey,
      action: "release",
    });
  }
}

async function handleCreateJob(
  c: Context<EdgeEnv>,
  deps: DirectorJobsRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, CreateJobSchema);
  if (parsed instanceof Response) return parsed;

  const creditCost = parsed.creditEstimate ?? deps.defaultJobCredits ?? 0;
  // B1 fix: persist the exact reservationKey used for reserveCredits so cancel/delete match it.
  const reservationKey = creditCost > 0 ? `dir-job:${randomUuid()}:attempt:1` : null;
  if (reservationKey !== null) {
    const reserved = await reserveCredits(deps.sql, {
      userId: ownerId,
      jobId: reservationKey,
      credits: creditCost,
    });
    if (!reserved.ok) {
      return jsonError(402, "insufficient_credits", "Insufficient credits for director job.");
    }
  }
  try {
    const job = await deps.jobsRepo.create({
      ownerId,
      projectId: parsed.projectId,
      jobType: parsed.jobType,
      prompt: parsed.prompt,
      configJson: parsed.configJson,
      reservedCredits: creditCost,
      reservationKey,
      attempt: 1,
    });
    return jsonResponse(201, { job });
  } catch {
    await releaseIfReserved(deps.sql, ownerId, reservationKey);
    return jsonError(500, "job_create_failed", "Failed to create director job.");
  }
}

async function handleGetJob(c: Context<EdgeEnv>, deps: DirectorJobsRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = getValidJobId(c);
  if (jobId instanceof Response) return jobId;
  const job = await deps.jobsRepo.findByIdForOwner(ownerId, jobId);
  if (job === null) return jsonError(404, "job_not_found", "Director job not found.");
  return jsonResponse(200, { job });
}

async function handlePatchJob(c: Context<EdgeEnv>, deps: DirectorJobsRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = getValidJobId(c);
  if (jobId instanceof Response) return jobId;
  const parsed = parseJson(c, PatchJobSchema);
  if (parsed instanceof Response) return parsed;

  const existing = await deps.jobsRepo.findByIdForOwner(ownerId, jobId);
  if (existing === null) return jsonError(404, "job_not_found", "Director job not found.");
  if (TERMINAL_STATUSES.has(existing.status)) {
    return jsonError(409, "job_terminal", "Terminal director jobs cannot be modified.");
  }
  const updated = await deps.jobsRepo.updateForOwner(ownerId, jobId, parsed);
  if (updated === null) return jsonError(404, "job_not_found", "Director job not found.");
  return jsonResponse(200, { job: updated });
}

async function handleDeleteJob(
  c: Context<EdgeEnv>,
  deps: DirectorJobsRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = getValidJobId(c);
  if (jobId instanceof Response) return jobId;

  const existing = await deps.jobsRepo.findByIdForOwner(ownerId, jobId);
  if (existing === null) return jsonError(404, "job_not_found", "Director job not found.");
  if (
    !TERMINAL_STATUSES.has(existing.status) &&
    existing.reservedCredits > 0 &&
    existing.reservationKey !== null
  ) {
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId: existing.reservationKey,
      action: "release",
    });
  }
  const deleted = await deps.jobsRepo.deleteForOwner(ownerId, jobId);
  if (!deleted) return jsonError(404, "job_not_found", "Director job not found.");
  return jsonResponse(200, { deleted: true, jobId });
}

async function handleCancelJob(
  c: Context<EdgeEnv>,
  deps: DirectorJobsRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = getValidJobId(c);
  if (jobId instanceof Response) return jobId;

  const existing = await deps.jobsRepo.findByIdForOwner(ownerId, jobId);
  if (existing === null) return jsonError(404, "job_not_found", "Director job not found.");
  if (TERMINAL_STATUSES.has(existing.status)) {
    return jsonError(409, "job_not_cancellable", "Terminal director jobs cannot be cancelled.");
  }
  if (existing.reservedCredits > 0 && existing.reservationKey !== null) {
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId: existing.reservationKey,
      action: "release",
    });
  }
  const updated = await deps.jobsRepo.updateForOwner(ownerId, jobId, {
    status: "cancelled",
    reservedCredits: 0,
    reservationKey: null,
  });
  return jsonResponse(200, { job: updated });
}

async function handleRetryJob(c: Context<EdgeEnv>, deps: DirectorJobsRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = getValidJobId(c);
  if (jobId instanceof Response) return jobId;

  const existing = await deps.jobsRepo.findByIdForOwner(ownerId, jobId);
  if (existing === null) return jsonError(404, "job_not_found", "Director job not found.");
  if (!RETRYABLE_STATUSES.has(existing.status)) {
    return jsonError(409, "job_not_retryable", "Only failed or cancelled jobs can be retried.");
  }
  // M1 fix: fresh per-attempt reservationKey prevents idempotency replay across retry cycles.
  const nextAttempt = existing.attempt + 1;
  const creditCost = deps.defaultJobCredits ?? 0;
  const reservationKey = creditCost > 0 ? `dir-job:${existing.id}:attempt:${nextAttempt}` : null;
  if (creditCost > 0 && reservationKey !== null) {
    const reserved = await reserveCredits(deps.sql, {
      userId: ownerId,
      jobId: reservationKey,
      credits: creditCost,
    });
    if (!reserved.ok) {
      return jsonError(402, "insufficient_credits", "Insufficient credits to retry director job.");
    }
  }
  const updated = await deps.jobsRepo.updateForOwner(ownerId, jobId, {
    status: "queued",
    stage: "understanding",
    progressPct: 0,
    errorCode: null,
    errorMessage: null,
    reservedCredits: creditCost,
    reservationKey,
    attempt: nextAttempt,
  });
  return jsonResponse(200, { job: updated });
}

/** Register Scene Director job CRUD + cancel/retry routes with strict owner scoping. */
export function registerDirectorJobRoutes(app: Hono<EdgeEnv>, deps: DirectorJobsRouteDeps): void {
  app.get("/api/ai/director/jobs", (c) => handleListJobs(c, deps));
  app.post("/api/ai/director/jobs", (c) => handleCreateJob(c, deps));
  app.get("/api/ai/director/jobs/:jobId", (c) => handleGetJob(c, deps));
  app.patch("/api/ai/director/jobs/:jobId", (c) => handlePatchJob(c, deps));
  app.delete("/api/ai/director/jobs/:jobId", (c) => handleDeleteJob(c, deps));
  app.post("/api/ai/director/jobs/:jobId/cancel", (c) => handleCancelJob(c, deps));
  app.post("/api/ai/director/jobs/:jobId/retry", (c) => handleRetryJob(c, deps));
}
