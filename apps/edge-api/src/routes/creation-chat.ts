import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

export const CREATION_CHAT_JOB_STATUSES = [
  "queued",
  "running",
  "paused",
  "completed",
  "failed",
  "cancelled",
] as const;
export const CREATION_CHAT_CONTROL_ACTIONS = ["pause", "resume", "steer"] as const;
export const MAX_SSE_EVENTS_PER_STREAM = 100;

export type CreationChatJobStatus = (typeof CREATION_CHAT_JOB_STATUSES)[number];
export type CreationChatControlAction = (typeof CREATION_CHAT_CONTROL_ACTIONS)[number];

const TERMINAL = new Set<CreationChatJobStatus>(["completed", "failed", "cancelled"]);
const RETRYABLE = new Set<CreationChatJobStatus>(["failed", "cancelled"]);

export interface CreationChatJobRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly projectId: string;
  readonly idempotencyKey: string;
  readonly prompt: string;
  readonly status: CreationChatJobStatus;
  readonly attempt: number;
  readonly reservedCredits: number;
  readonly reservationKey: string | null;
  readonly configJson: Readonly<Record<string, unknown>>;
  readonly resultJson: Readonly<Record<string, unknown>> | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly completedAtMs: number | null;
}

export interface CreationChatEventRecord {
  readonly id: string;
  readonly jobId: string;
  readonly ownerId: string;
  readonly seq: number;
  readonly eventType: string;
  readonly payloadJson: Readonly<Record<string, unknown>>;
  readonly createdAtMs: number;
}

export interface CreationChatAssetRecord {
  readonly id: string;
  readonly projectId: string;
  readonly ownerId: string;
  readonly sha256: string;
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly durationFlicks: number | null;
  readonly masterW: number | null;
  readonly masterH: number | null;
  readonly createdAtMs: number;
}

export type CreationChatJobPatch = Partial<
  Pick<
    CreationChatJobRecord,
    | "status"
    | "attempt"
    | "reservedCredits"
    | "reservationKey"
    | "configJson"
    | "errorCode"
    | "errorMessage"
  >
>;

export interface ICreationChatJobsRepo {
  listByOwner(
    ownerId: string,
    filter?: { readonly projectId?: string; readonly status?: CreationChatJobStatus },
  ): Promise<readonly CreationChatJobRecord[]>;
  findByIdForOwner(ownerId: string, jobId: string): Promise<CreationChatJobRecord | null>;
  findByOwnerAndIdempotencyKey(
    ownerId: string,
    idempotencyKey: string,
  ): Promise<CreationChatJobRecord | null>;
  claimRunningSlot(
    input: Pick<
      CreationChatJobRecord,
      "ownerId" | "projectId" | "idempotencyKey" | "prompt" | "configJson"
    >,
  ): Promise<CreationChatJobRecord | "conflict">;
  attachReservation(
    ownerId: string,
    jobId: string,
    reservationKey: string | null,
    reservedCredits: number,
  ): Promise<CreationChatJobRecord | null>;
  updateForOwner(
    ownerId: string,
    jobId: string,
    patch: CreationChatJobPatch,
  ): Promise<CreationChatJobRecord | null>;
  deleteForOwner(ownerId: string, jobId: string): Promise<boolean>;
}

export interface ICreationChatEventsRepo {
  listAfterCursor(
    ownerId: string,
    jobId: string,
    lastEventId: string | null,
    limit: number,
  ): Promise<readonly CreationChatEventRecord[]>;
}

export interface ICreationChatAssetsRepo {
  projectExistsForOwner(projectId: string, ownerId: string): Promise<boolean>;
  listProjectAssets(
    ownerId: string,
    projectId: string,
  ): Promise<readonly CreationChatAssetRecord[]>;
}

export interface CreationChatRouteDeps {
  readonly jobsRepo: ICreationChatJobsRepo;
  readonly eventsRepo: ICreationChatEventsRepo;
  readonly assetsRepo: ICreationChatAssetsRepo;
  readonly sql: ILedgerSqlExecutor;
  readonly defaultJobCredits?: number;
  readonly maxSseEvents?: number;
}

const CreateSchema = z
  .object({
    projectId: z.string().uuid(),
    idempotencyKey: z.string().trim().min(1).max(128),
    prompt: z.string().trim().min(1).max(4_000),
    configJson: z.record(z.unknown()).default({}),
    creditEstimate: z.number().int().min(0).max(1_000).optional(),
  })
  .strict();

const ControlSchema = z
  .object({
    action: z.enum(CREATION_CHAT_CONTROL_ACTIONS),
    instruction: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict();

type OwnedJob = { readonly ownerId: string; readonly job: CreationChatJobRecord };

function parseJson<T>(c: Context<EdgeEnv>, schema: z.ZodType<T, z.ZodTypeDef, unknown>) {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const p = schema.safeParse(raw);
  return p.success ? p.data : jsonError(400, "invalid_request", "Invalid request payload.");
}

async function loadJob(
  c: Context<EdgeEnv>,
  d: CreationChatRouteDeps,
): Promise<OwnedJob | Response> {
  const ownerId = getOwnerId(c);
  const jobId = c.req.param("jobId") ?? "";
  if (!isUuid(jobId)) return jsonError(400, "invalid_job_id", "jobId must be a valid UUID.");
  const job = await d.jobsRepo.findByIdForOwner(ownerId, jobId);
  return job === null
    ? jsonError(404, "job_not_found", "Creation chat job not found.")
    : { ownerId, job };
}

async function releaseHold(sql: ILedgerSqlExecutor, ownerId: string, key: string | null) {
  if (key !== null) {
    await settleOrReleaseCredits(sql, { userId: ownerId, jobId: key, action: "release" });
  }
}

async function handleListJobs(c: Context<EdgeEnv>, d: CreationChatRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const projectId = c.req.query("projectId");
  const status = c.req.query("status");
  if (projectId !== undefined && !isUuid(projectId)) {
    return jsonError(400, "invalid_project_id", "projectId must be a valid UUID.");
  }
  if (status !== undefined && !(CREATION_CHAT_JOB_STATUSES as readonly string[]).includes(status)) {
    return jsonError(400, "invalid_status", "Unknown creation chat job status filter.");
  }
  const jobs = await d.jobsRepo.listByOwner(ownerId, {
    ...(projectId !== undefined ? { projectId } : {}),
    ...(status !== undefined ? { status: status as CreationChatJobStatus } : {}),
  });
  return jsonResponse(200, { jobs });
}

async function reserveForClaim(
  d: CreationChatRouteDeps,
  ownerId: string,
  claimed: CreationChatJobRecord,
  credits: number,
): Promise<Response> {
  const key = credits > 0 ? `chat-job:${claimed.id}:attempt:1` : null;
  if (key !== null) {
    const res = await reserveCredits(d.sql, { userId: ownerId, jobId: key, credits });
    if (!res.ok) {
      await d.jobsRepo.updateForOwner(ownerId, claimed.id, {
        status: "failed",
        errorCode: "insufficient_credits",
        errorMessage: "Insufficient credits.",
      });
      return jsonError(402, "insufficient_credits", "Insufficient credits for creation chat job.");
    }
  }
  try {
    const updated = await d.jobsRepo.attachReservation(ownerId, claimed.id, key, credits);
    return jsonResponse(201, { job: updated ?? claimed, replayed: false });
  } catch {
    await releaseHold(d.sql, ownerId, key);
    await d.jobsRepo.updateForOwner(ownerId, claimed.id, {
      status: "failed",
      errorCode: "reservation_persist_failed",
      errorMessage: "Failed to persist reservation.",
    });
    return jsonError(500, "job_create_failed", "Failed to create creation chat job.");
  }
}

async function handleCreateJob(c: Context<EdgeEnv>, d: CreationChatRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const p = parseJson(c, CreateSchema);
  if (p instanceof Response) return p;
  if (!(await d.assetsRepo.projectExistsForOwner(p.projectId, ownerId))) {
    return jsonError(404, "project_not_found", "Project not found.");
  }
  const existing = await d.jobsRepo.findByOwnerAndIdempotencyKey(ownerId, p.idempotencyKey);
  if (existing !== null) {
    return existing.projectId !== p.projectId || existing.prompt !== p.prompt
      ? jsonError(409, "idempotency_key_conflict", "idempotencyKey is bound to another job.")
      : jsonResponse(200, { job: existing, replayed: true });
  }
  // Claim running slot BEFORE reserving credits so concurrent duplicates never double-hold.
  const claimed = await d.jobsRepo.claimRunningSlot({
    ownerId,
    projectId: p.projectId,
    idempotencyKey: p.idempotencyKey,
    prompt: p.prompt,
    configJson: p.configJson,
  });
  if (claimed === "conflict") {
    return jsonError(409, "job_slot_conflict", "A matching creation chat job is already running.");
  }
  return reserveForClaim(d, ownerId, claimed, p.creditEstimate ?? d.defaultJobCredits ?? 0);
}

async function applyControl(
  d: CreationChatRouteDeps,
  { ownerId, job }: OwnedJob,
  p: z.infer<typeof ControlSchema>,
): Promise<Response> {
  if (p.action === "pause") {
    if (job.status !== "running" && job.status !== "queued") {
      return jsonError(409, "invalid_transition", "Only queued or running jobs can be paused.");
    }
    return jsonResponse(200, {
      job: await d.jobsRepo.updateForOwner(ownerId, job.id, { status: "paused" }),
      action: "pause",
    });
  }
  if (p.action === "resume") {
    if (job.status !== "paused") {
      return jsonError(409, "invalid_transition", "Only paused jobs can be resumed.");
    }
    return jsonResponse(200, {
      job: await d.jobsRepo.updateForOwner(ownerId, job.id, { status: "running" }),
      action: "resume",
    });
  }
  if (p.instruction === undefined) {
    return jsonError(400, "missing_instruction", "Steer action requires an instruction.");
  }
  const job2 = await d.jobsRepo.updateForOwner(ownerId, job.id, {
    configJson: { ...job.configJson, lastSteerInstruction: p.instruction },
  });
  return jsonResponse(200, { job: job2, action: "steer" });
}

async function handleRetryJob(c: Context<EdgeEnv>, d: CreationChatRouteDeps): Promise<Response> {
  const loaded = await loadJob(c, d);
  if (loaded instanceof Response) return loaded;
  if (!RETRYABLE.has(loaded.job.status)) {
    return jsonError(409, "job_not_retryable", "Only failed or cancelled jobs can be retried.");
  }
  const nextAttempt = loaded.job.attempt + 1;
  const credits = d.defaultJobCredits ?? 0;
  const key = credits > 0 ? `chat-job:${loaded.job.id}:attempt:${nextAttempt}` : null;
  if (key !== null) {
    const res = await reserveCredits(d.sql, { userId: loaded.ownerId, jobId: key, credits });
    if (!res.ok) return jsonError(402, "insufficient_credits", "Insufficient credits to retry.");
  }
  try {
    const job = await d.jobsRepo.updateForOwner(loaded.ownerId, loaded.job.id, {
      status: "queued",
      attempt: nextAttempt,
      errorCode: null,
      errorMessage: null,
      reservedCredits: credits,
      reservationKey: key,
    });
    if (job === null) {
      await releaseHold(d.sql, loaded.ownerId, key);
      return jsonError(404, "job_not_found", "Creation chat job not found.");
    }
    return jsonResponse(200, { job });
  } catch {
    await releaseHold(d.sql, loaded.ownerId, key);
    return jsonError(500, "job_retry_failed", "Failed to retry creation chat job.");
  }
}

async function handleJobEvents(c: Context<EdgeEnv>, d: CreationChatRouteDeps): Promise<Response> {
  const loaded = await loadJob(c, d);
  if (loaded instanceof Response) return loaded;
  const cursor = c.req.header("last-event-id") ?? c.req.query("lastEventId") ?? null;
  const cap = Math.min(d.maxSseEvents ?? MAX_SSE_EVENTS_PER_STREAM, MAX_SSE_EVENTS_PER_STREAM);
  const raw = Number(c.req.query("maxEvents") ?? String(cap));
  const limit = Number.isFinite(raw) ? Math.min(Math.max(1, Math.trunc(raw)), cap) : cap;
  const events = await d.eventsRepo.listAfterCursor(loaded.ownerId, loaded.job.id, cursor, limit);
  const enc = new TextEncoder();
  const signal = c.req.raw.signal;
  let closed = signal.aborted;
  const onAbort = () => {
    closed = true;
  };
  signal.addEventListener("abort", onAbort, { once: true });
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      let n = 0;
      for (const e of events) {
        if (closed || n >= limit) break;
        const data = JSON.stringify({
          id: e.id,
          seq: e.seq,
          eventType: e.eventType,
          payload: e.payloadJson,
          createdAtMs: e.createdAtMs,
        });
        const safeId = e.id.replace(/[\r\n]/g, "");
        const safeEvent = e.eventType.replace(/[\r\n]/g, "");
        ctrl.enqueue(enc.encode(`id: ${safeId}\nevent: ${safeEvent}\ndata: ${data}\n\n`));
        n++;
      }
      signal.removeEventListener("abort", onAbort);
      if (!closed) {
        closed = true;
        ctrl.close();
      }
    },
    cancel() {
      closed = true;
      signal.removeEventListener("abort", onAbort);
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Register Creation Chat orchestration, SSE event stream, and project asset routes. */
export function registerCreationChatRoutes(app: Hono<EdgeEnv>, deps: CreationChatRouteDeps): void {
  app.get("/api/creation-chat/jobs", (c) => handleListJobs(c, deps));
  app.post("/api/creation-chat/jobs", (c) => handleCreateJob(c, deps));
  app.get("/api/creation-chat/jobs/:jobId", async (c) => {
    const l = await loadJob(c, deps);
    return l instanceof Response ? l : jsonResponse(200, { job: l.job });
  });
  app.delete("/api/creation-chat/jobs/:jobId", async (c) => {
    const l = await loadJob(c, deps);
    if (l instanceof Response) return l;
    if (!TERMINAL.has(l.job.status) && l.job.reservedCredits > 0) {
      await releaseHold(deps.sql, l.ownerId, l.job.reservationKey);
    }
    return (await deps.jobsRepo.deleteForOwner(l.ownerId, l.job.id))
      ? jsonResponse(200, { deleted: true, jobId: l.job.id })
      : jsonError(404, "job_not_found", "Creation chat job not found.");
  });
  app.post("/api/creation-chat/jobs/:jobId/cancel", async (c) => {
    const l = await loadJob(c, deps);
    if (l instanceof Response) return l;
    if (TERMINAL.has(l.job.status)) {
      return jsonError(
        409,
        "job_not_cancellable",
        "Terminal creation chat jobs cannot be cancelled.",
      );
    }
    if (l.job.reservedCredits > 0) await releaseHold(deps.sql, l.ownerId, l.job.reservationKey);
    const job = await deps.jobsRepo.updateForOwner(l.ownerId, l.job.id, {
      status: "cancelled",
      reservedCredits: 0,
      reservationKey: null,
    });
    return jsonResponse(200, { job });
  });
  app.post("/api/creation-chat/jobs/:jobId/control", async (c) => {
    const l = await loadJob(c, deps);
    if (l instanceof Response) return l;
    const p = parseJson(c, ControlSchema);
    if (p instanceof Response) return p;
    return TERMINAL.has(l.job.status)
      ? jsonError(409, "job_terminal", "Terminal creation chat jobs cannot be controlled.")
      : applyControl(deps, l, p);
  });
  app.post("/api/creation-chat/jobs/:jobId/retry", (c) => handleRetryJob(c, deps));
  app.get("/api/creation-chat/jobs/:jobId/events", (c) => handleJobEvents(c, deps));
  app.get("/api/creation-chat/projects/:projectId/assets", async (c) => {
    const ownerId = getOwnerId(c);
    const projectId = c.req.param("projectId") ?? "";
    if (!isUuid(projectId)) return jsonError(400, "invalid_project_id", "Invalid projectId.");
    if (!(await deps.assetsRepo.projectExistsForOwner(projectId, ownerId))) {
      return jsonError(404, "project_not_found", "Project not found.");
    }
    return jsonResponse(200, {
      projectId,
      assets: await deps.assetsRepo.listProjectAssets(ownerId, projectId),
    });
  });
}
