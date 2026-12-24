import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../../auth/access-token";
import { randomUuid } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";
import type { IToolsFolderRepository } from "./folders";
import { parseJsonBody, parsePagination } from "./shared";

export type ToolJobKind =
  | "script_gen"
  | "image_gen"
  | "sfx_mint"
  | "vision_analyze"
  | "caption_translate";

export type ToolJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface ToolJobRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly kind: ToolJobKind;
  readonly status: ToolJobStatus;
  readonly inputJson: Readonly<Record<string, unknown>>;
  readonly outputJson: Readonly<Record<string, unknown>> | null;
  readonly errorCode: string | null;
  readonly estimatedCredits: number;
  readonly actualCredits: number | null;
  readonly attachedProjectId: string | null;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface ToolLedgerEntry {
  readonly id: string;
  readonly ownerId: string;
  readonly jobId: string | null;
  readonly kind: string;
  readonly deltaCredits: number;
  readonly balanceAfter: number;
  readonly createdAtMs: number;
}

export interface IToolsJobRepository {
  listForOwner(
    ownerId: string,
    opts: { readonly limit: number; readonly offset: number },
  ): Promise<readonly ToolJobRecord[]>;
  findById(jobId: string): Promise<ToolJobRecord | null>;
  create(record: ToolJobRecord): Promise<ToolJobRecord>;
  updateForOwner(
    jobId: string,
    ownerId: string,
    patch: {
      readonly status?: ToolJobStatus;
      readonly outputJson?: Readonly<Record<string, unknown>> | null;
      readonly errorCode?: string | null;
      readonly actualCredits?: number | null;
      readonly attachedProjectId?: string | null;
      readonly updatedAtMs: number;
    },
  ): Promise<ToolJobRecord | null>;
  listLedgerForOwner(
    ownerId: string,
    opts: { readonly limit: number; readonly offset: number },
  ): Promise<readonly ToolLedgerEntry[]>;
}

export interface ToolExecutionResult {
  readonly outputJson: Readonly<Record<string, unknown>>;
  readonly actualCredits?: number;
}

export interface IToolJobRunner {
  estimateCredits(kind: ToolJobKind, input: Readonly<Record<string, unknown>>): number;
  run(
    kind: ToolJobKind,
    input: Readonly<Record<string, unknown>>,
    ctx: { readonly ownerId: string; readonly jobId: string },
  ): Promise<ToolExecutionResult>;
}

export interface ToolsJobRouteDeps {
  readonly jobsRepo: IToolsJobRepository;
  readonly foldersRepo: IToolsFolderRepository;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly runner: IToolJobRunner;
  readonly nowFn: () => number;
}

const JOB_KINDS = [
  "script_gen",
  "image_gen",
  "sfx_mint",
  "vision_analyze",
  "caption_translate",
] as const;

const CreateJobSchema = z
  .object({
    kind: z.enum(JOB_KINDS),
    inputJson: z.record(z.unknown()).default({}),
  })
  .strict();

const EstimateSchema = CreateJobSchema;
const RunJobSchema = CreateJobSchema;

const AttachProjectSchema = z
  .object({
    projectId: z.string().uuid(),
  })
  .strict();

const DEFAULT_CREDITS: Readonly<Record<ToolJobKind, number>> = {
  script_gen: 1,
  image_gen: 5,
  sfx_mint: 3,
  vision_analyze: 2,
  caption_translate: 1,
};

function computeEstimate(
  runner: IToolJobRunner,
  kind: ToolJobKind,
  inputJson: Readonly<Record<string, unknown>>,
): number {
  const raw = runner.estimateCredits(kind, inputJson);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_CREDITS[kind];
  return Math.min(Math.max(1, Math.ceil(raw)), 1_000);
}

async function handleCreateJob(c: Context<EdgeEnv>, deps: ToolsJobRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, CreateJobSchema);
  if (body instanceof Response) return body;
  const now = deps.nowFn();
  const estimatedCredits = computeEstimate(deps.runner, body.kind, body.inputJson);
  const job = await deps.jobsRepo.create({
    id: randomUuid(),
    ownerId,
    kind: body.kind,
    status: "queued",
    inputJson: body.inputJson,
    outputJson: null,
    errorCode: null,
    estimatedCredits,
    actualCredits: null,
    attachedProjectId: null,
    createdAtMs: now,
    updatedAtMs: now,
  });
  return jsonResponse(201, { job });
}

async function handleEstimate(c: Context<EdgeEnv>, deps: ToolsJobRouteDeps): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, EstimateSchema);
  if (body instanceof Response) return body;
  const estimatedCredits = computeEstimate(deps.runner, body.kind, body.inputJson);
  return jsonResponse(200, { kind: body.kind, estimatedCredits });
}

async function executeWithCredits(
  deps: ToolsJobRouteDeps,
  ownerId: string,
  jobId: string,
  kind: ToolJobKind,
  inputJson: Readonly<Record<string, unknown>>,
  estimatedCredits: number,
): Promise<Response> {
  const ledgerJobId = `tools:${jobId}`;
  try {
    const output = await deps.runner.run(kind, inputJson, { ownerId, jobId });
    const actualCredits =
      output.actualCredits !== undefined
        ? Math.min(Math.max(0, Math.ceil(output.actualCredits)), estimatedCredits)
        : estimatedCredits;
    const settled = await settleOrReleaseCredits(deps.ledgerExecutor, {
      userId: ownerId,
      jobId: ledgerJobId,
      action: "settle",
      actualCredits,
    });
    if (!settled.ok) throw new Error("credit_settlement_failed");
    const job = await deps.jobsRepo.updateForOwner(jobId, ownerId, {
      status: "succeeded",
      outputJson: output.outputJson,
      errorCode: null,
      actualCredits,
      updatedAtMs: deps.nowFn(),
    });
    return jsonResponse(200, {
      job,
      creditsUsed: actualCredits,
      availableAfter: settled.availableAfter,
    });
  } catch {
    await settleOrReleaseCredits(deps.ledgerExecutor, {
      userId: ownerId,
      jobId: ledgerJobId,
      action: "release",
    }).catch(() => {});
    await deps.jobsRepo
      .updateForOwner(jobId, ownerId, {
        status: "failed",
        errorCode: "tool_execution_failed",
        actualCredits: 0,
        updatedAtMs: deps.nowFn(),
      })
      .catch(() => {});
    return jsonError(502, "tool_execution_failed", "Tool job execution failed; hold released.");
  }
}

async function handleRunJob(c: Context<EdgeEnv>, deps: ToolsJobRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, RunJobSchema);
  if (body instanceof Response) return body;
  const jobId = randomUuid();
  const ledgerJobId = `tools:${jobId}`;
  const estimatedCredits = computeEstimate(deps.runner, body.kind, body.inputJson);
  const hold = await reserveCredits(deps.ledgerExecutor, {
    userId: ownerId,
    jobId: ledgerJobId,
    credits: estimatedCredits,
  });
  if (!hold.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits to run tool job.");
  }
  const now = deps.nowFn();
  try {
    await deps.jobsRepo.create({
      id: jobId,
      ownerId,
      kind: body.kind,
      status: "running",
      inputJson: body.inputJson,
      outputJson: null,
      errorCode: null,
      estimatedCredits,
      actualCredits: null,
      attachedProjectId: null,
      createdAtMs: now,
      updatedAtMs: now,
    });
  } catch {
    await settleOrReleaseCredits(deps.ledgerExecutor, {
      userId: ownerId,
      jobId: ledgerJobId,
      action: "release",
    }).catch(() => {});
    return jsonError(500, "job_creation_failed", "Failed to persist tool job; hold released.");
  }
  return executeWithCredits(deps, ownerId, jobId, body.kind, body.inputJson, estimatedCredits);
}

async function handleGetJob(c: Context<EdgeEnv>, deps: ToolsJobRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = c.req.param("jobId") ?? "";
  if (!isUuid(jobId)) return jsonError(400, "invalid_job_id", "Invalid jobId.");
  const job = await deps.jobsRepo.findById(jobId);
  if (job === null) return jsonError(404, "not_found", "Job not found.");
  if (job.ownerId !== ownerId) return jsonError(403, "forbidden", "Access denied.");
  return jsonResponse(200, { job });
}

async function handleAttachProject(
  c: Context<EdgeEnv>,
  deps: ToolsJobRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = c.req.param("jobId") ?? "";
  if (!isUuid(jobId)) return jsonError(400, "invalid_job_id", "Invalid jobId.");
  const body = parseJsonBody(c, AttachProjectSchema);
  if (body instanceof Response) return body;

  const job = await deps.jobsRepo.findById(jobId);
  if (job === null) return jsonError(404, "not_found", "Job not found.");
  if (job.ownerId !== ownerId) return jsonError(403, "forbidden", "Access denied.");

  const project = await deps.foldersRepo.findProjectById(body.projectId);
  if (project === null) return jsonError(404, "project_not_found", "Project not found.");
  if (project.ownerId !== ownerId) return jsonError(403, "forbidden", "Access denied.");

  const updated = await deps.jobsRepo.updateForOwner(jobId, ownerId, {
    attachedProjectId: body.projectId,
    updatedAtMs: deps.nowFn(),
  });
  return jsonResponse(200, { job: updated });
}

export function registerToolsJobRoutes(app: Hono<EdgeEnv>, deps: ToolsJobRouteDeps): void {
  app.get("/api/tools/jobs", async (c) => {
    const ownerId = getOwnerId(c);
    const jobs = await deps.jobsRepo.listForOwner(ownerId, parsePagination(c));
    return jsonResponse(200, { jobs });
  });
  app.post("/api/tools/jobs", (c) => handleCreateJob(c, deps));
  app.post("/api/tools/jobs/estimate", (c) => handleEstimate(c, deps));
  app.post("/api/tools/jobs/run", (c) => handleRunJob(c, deps));
  app.get("/api/tools/jobs/:jobId", (c) => handleGetJob(c, deps));
  app.post("/api/tools/jobs/:jobId/attach-project", (c) => handleAttachProject(c, deps));
  app.get("/api/tools/ledger", async (c) => {
    const ownerId = getOwnerId(c);
    const entries = await deps.jobsRepo.listLedgerForOwner(ownerId, parsePagination(c));
    return jsonResponse(200, { entries });
  });
}
