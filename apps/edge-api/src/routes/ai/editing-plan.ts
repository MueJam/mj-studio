import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  clipId,
  createDeltaBundle,
  type DeltaBundle,
  durationFlicks,
  ExecuteMode,
  msToFlicks,
  nonNegativeFlicks,
  revisionNumber,
  TransactionActor,
  TransactionBuilder,
  trackId,
  transactionId,
} from "../../../../../packages/sdk/src/index";
import { isUuid } from "../../auth/access-token";
import { randomUuid } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";
import { parseJsonBody } from "../tools/shared";

export const DEFAULT_EDITING_PLAN_CREDITS = 3;
export const DEFAULT_POST_RENDER_REVIEW_CREDITS = 2;
export const DEFAULT_POST_RENDER_REPAIR_CREDITS = 3;
const IdStr = z.string().trim().min(1).max(128);
const MsNum = z.number().finite().min(0).max(86_400_000);
const BaseRevNum = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0);
const PosMs = z.number().finite().positive().max(86_400_000);

export const SuggestedOpSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("remove_clip"), clipId: IdStr }).strict(),
  z
    .object({
      kind: z.literal("trim_clip"),
      clipId: IdStr,
      startMs: MsNum,
      durationMs: PosMs,
      sourceInMs: MsNum,
    })
    .strict(),
  z
    .object({ kind: z.literal("move_clip"), clipId: IdStr, targetTrackId: IdStr, startMs: MsNum })
    .strict(),
  z.object({ kind: z.literal("set_track_muted"), trackId: IdStr, muted: z.boolean() }).strict(),
]);
export type SuggestedTimelineOp = z.infer<typeof SuggestedOpSchema>;

export interface EditingSuggestionRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly projectId: string;
  readonly baseRev: number;
  readonly title: string;
  readonly reason: string;
  readonly status: "proposed" | "applied" | "undone";
  readonly ops: readonly SuggestedTimelineOp[];
  readonly inverseOps: readonly SuggestedTimelineOp[];
  readonly deltaBundle: DeltaBundle;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}
export type NewEditingSuggestionInput = Omit<
  EditingSuggestionRecord,
  "id" | "status" | "createdAtMs" | "updatedAtMs"
>;
export interface IEditingSuggestionRepo {
  create(input: NewEditingSuggestionInput): Promise<EditingSuggestionRecord>;
  findByIdForOwner(ownerId: string, suggestionId: string): Promise<EditingSuggestionRecord | null>;
  updateStatusForOwner(
    ownerId: string,
    suggestionId: string,
    status: "proposed" | "applied" | "undone",
  ): Promise<EditingSuggestionRecord | null>;
}
export interface IEditingPlanPort {
  analyzePlan(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly prompt: string;
    readonly transcript?: string;
    readonly durationMs?: number;
  }): Promise<{
    readonly summary: string;
    readonly suggestions: readonly {
      readonly title: string;
      readonly reason: string;
      readonly ops: readonly SuggestedTimelineOp[];
      readonly inverseOps?: readonly SuggestedTimelineOp[];
    }[];
  }>;
  reviewRenderedVideo(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly renderAssetId: string;
    readonly notes?: string;
  }): Promise<{
    readonly score: number;
    readonly issues: readonly {
      readonly id: string;
      readonly severity: "low" | "medium" | "high";
      readonly timeMs: number;
      readonly message: string;
    }[];
  }>;
  planRepair(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly issueIds: readonly string[];
    readonly baseRev: number;
  }): Promise<{ readonly summary: string; readonly ops: readonly SuggestedTimelineOp[] }>;
}
export interface EditingPlanRouteDeps {
  readonly planner: IEditingPlanPort;
  readonly suggestionsRepo: IEditingSuggestionRepo;
  readonly sql: ILedgerSqlExecutor;
  readonly projectExistsForOwner?: (projectId: string, ownerId: string) => Promise<boolean>;
  readonly credits?: {
    readonly analyzePlan?: number;
    readonly postRenderReview?: number;
    readonly postRenderRepair?: number;
  };
}

const AnalyzePlanBodySchema = z
  .object({
    projectId: z.string().uuid(),
    baseRev: BaseRevNum,
    prompt: z.string().trim().min(1).max(2_000),
    transcript: z.string().max(40_000).optional(),
    durationMs: PosMs.optional(),
  })
  .strict();
const SuggestionActionBodySchema = z
  .object({ suggestionId: z.string().uuid(), projectId: z.string().uuid().optional() })
  .strict();
const PostRenderReviewBodySchema = z
  .object({
    projectId: z.string().uuid(),
    renderAssetId: IdStr,
    notes: z.string().max(2_000).optional(),
  })
  .strict();
const PostRenderRepairBodySchema = z
  .object({
    projectId: z.string().uuid(),
    baseRev: BaseRevNum,
    issueIds: z.array(IdStr).min(1).max(50),
  })
  .strict();

async function ensureProjectOwned(
  deps: EditingPlanRouteDeps,
  projectId: string,
  ownerId: string,
): Promise<Response | null> {
  if (deps.projectExistsForOwner === undefined) return null;
  try {
    const exists = await deps.projectExistsForOwner(projectId, ownerId);
    return exists ? null : jsonError(404, "project_not_found", "Project not found.");
  } catch {
    return jsonError(500, "project_lookup_failed", "Failed to verify project ownership.");
  }
}

/** Compile ms-based suggested ops into a Flicks-exact `@muejam/sdk` `DeltaBundle`. */
export function compileSuggestedOpsToBundle(input: {
  readonly bundleId: string;
  readonly baseRev: number;
  readonly label: string;
  readonly mode: ExecuteMode;
  readonly ops: readonly SuggestedTimelineOp[];
}): DeltaBundle {
  const rev = revisionNumber(input.baseRev);
  const builder = new TransactionBuilder({
    txId: transactionId(input.bundleId),
    baseRev: rev,
    provenance: { actor: TransactionActor.Agent, label: input.label },
  });
  for (const op of input.ops) {
    if (op.kind === "remove_clip") builder.removeClip(clipId(op.clipId));
    else if (op.kind === "trim_clip")
      builder.trimClip(
        clipId(op.clipId),
        nonNegativeFlicks(msToFlicks(op.startMs)),
        durationFlicks(Math.max(1, msToFlicks(op.durationMs))),
        nonNegativeFlicks(msToFlicks(op.sourceInMs)),
      );
    else if (op.kind === "move_clip")
      builder.moveClip(
        clipId(op.clipId),
        trackId(op.targetTrackId),
        nonNegativeFlicks(msToFlicks(op.startMs)),
      );
    else builder.setTrackState(trackId(op.trackId), { muted: op.muted });
  }
  return createDeltaBundle({
    bundleId: transactionId(input.bundleId),
    baseRev: rev,
    mode: input.mode,
    transactions: [builder.build()],
  });
}

async function runWithHold<T>(
  sql: ILedgerSqlExecutor,
  ownerId: string,
  jobId: string,
  credits: number,
  work: () => Promise<T>,
  errorCode: string,
  errorMessage: string,
): Promise<
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly response: Response }
> {
  const reserved = await reserveCredits(sql, { userId: ownerId, jobId, credits });
  if (!reserved.ok)
    return {
      ok: false,
      response: jsonError(402, "insufficient_credits", "Insufficient credits for this operation."),
    };
  try {
    return { ok: true, value: await work() };
  } catch {
    await settleOrReleaseCredits(sql, { userId: ownerId, jobId, action: "release" });
    return { ok: false, response: jsonError(502, errorCode, errorMessage) };
  }
}

async function handleAnalyzePlan(
  c: Context<EdgeEnv>,
  deps: EditingPlanRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, AnalyzePlanBodySchema);
  if (body instanceof Response) return body;
  const denied = await ensureProjectOwned(deps, body.projectId, ownerId);
  if (denied !== null) return denied;

  const creditCost = deps.credits?.analyzePlan ?? DEFAULT_EDITING_PLAN_CREDITS;
  const jobId = `editing-plan:${ownerId}:${randomUuid()}`;
  const run = await runWithHold(
    deps.sql,
    ownerId,
    jobId,
    creditCost,
    () =>
      deps.planner.analyzePlan({
        ownerId,
        projectId: body.projectId,
        prompt: body.prompt,
        ...(body.transcript !== undefined ? { transcript: body.transcript } : {}),
        ...(body.durationMs !== undefined ? { durationMs: body.durationMs } : {}),
      }),
    "editing_plan_failed",
    "AI editing planner failed to analyze the project.",
  );
  if (!run.ok) return run.response;

  const persisted: EditingSuggestionRecord[] = [];
  try {
    for (const s of run.value.suggestions) {
      const bundle = compileSuggestedOpsToBundle({
        bundleId: `edit-plan:${randomUuid()}`,
        baseRev: body.baseRev,
        label: s.title,
        mode: ExecuteMode.DryRun,
        ops: s.ops,
      });
      persisted.push(
        await deps.suggestionsRepo.create({
          ownerId,
          projectId: body.projectId,
          baseRev: body.baseRev,
          title: s.title,
          reason: s.reason,
          ops: s.ops,
          inverseOps: s.inverseOps ?? [],
          deltaBundle: bundle,
        }),
      );
    }
  } catch {
    await settleOrReleaseCredits(deps.sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(500, "suggestion_persist_failed", "Failed to persist editing suggestions.");
  }

  await settleOrReleaseCredits(deps.sql, {
    userId: ownerId,
    jobId,
    action: "settle",
    actualCredits: creditCost,
  });
  return jsonResponse(200, {
    summary: run.value.summary,
    suggestions: persisted,
    creditsCharged: creditCost,
  });
}

async function handleToggleSuggestion(
  c: Context<EdgeEnv>,
  deps: EditingPlanRouteDeps,
  targetStatus: "applied" | "undone",
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, SuggestionActionBodySchema);
  if (body instanceof Response) return body;
  if (!isUuid(body.suggestionId))
    return jsonError(400, "invalid_suggestion_id", "suggestionId must be a valid UUID.");

  let existing: EditingSuggestionRecord | null;
  try {
    existing = await deps.suggestionsRepo.findByIdForOwner(ownerId, body.suggestionId);
  } catch {
    return jsonError(500, "suggestion_lookup_failed", "Failed to load suggestion.");
  }
  if (existing === null)
    return jsonError(404, "suggestion_not_found", "Editing suggestion not found.");
  if (body.projectId !== undefined && existing.projectId !== body.projectId)
    return jsonError(403, "forbidden", "Suggestion does not belong to this project.");

  let updated: EditingSuggestionRecord | null;
  try {
    updated = await deps.suggestionsRepo.updateStatusForOwner(
      ownerId,
      body.suggestionId,
      targetStatus,
    );
  } catch {
    return jsonError(500, "suggestion_update_failed", "Failed to update suggestion status.");
  }
  if (updated === null)
    return jsonError(404, "suggestion_not_found", "Editing suggestion not found.");

  const deltaBundle = compileSuggestedOpsToBundle({
    bundleId: `edit-${targetStatus}:${randomUuid()}`,
    baseRev: existing.baseRev,
    label: `${targetStatus === "applied" ? "Apply" : "Undo"}: ${existing.title}`,
    mode: ExecuteMode.Propose,
    ops: targetStatus === "applied" ? existing.ops : existing.inverseOps,
  });
  return jsonResponse(200, { suggestion: updated, deltaBundle });
}

async function runHeldProjectAction<T extends Record<string, unknown>>(
  c: Context<EdgeEnv>,
  deps: EditingPlanRouteDeps,
  opts: {
    readonly projectId: string;
    readonly jobPrefix: string;
    readonly credits: number;
    readonly errorCode: string;
    readonly errorMessage: string;
    readonly work: (ownerId: string) => Promise<T>;
  },
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const denied = await ensureProjectOwned(deps, opts.projectId, ownerId);
  if (denied !== null) return denied;
  const jobId = `${opts.jobPrefix}:${ownerId}:${randomUuid()}`;
  const run = await runWithHold(
    deps.sql,
    ownerId,
    jobId,
    opts.credits,
    () => opts.work(ownerId),
    opts.errorCode,
    opts.errorMessage,
  );
  if (!run.ok) return run.response;
  await settleOrReleaseCredits(deps.sql, {
    userId: ownerId,
    jobId,
    action: "settle",
    actualCredits: opts.credits,
  });
  return jsonResponse(200, { ...run.value, creditsCharged: opts.credits });
}

async function handlePostRenderReview(
  c: Context<EdgeEnv>,
  deps: EditingPlanRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, PostRenderReviewBodySchema);
  if (body instanceof Response) return body;
  return runHeldProjectAction(c, deps, {
    projectId: body.projectId,
    jobPrefix: "post-render-review",
    credits: deps.credits?.postRenderReview ?? DEFAULT_POST_RENDER_REVIEW_CREDITS,
    errorCode: "post_render_review_failed",
    errorMessage: "Post-render review provider failed.",
    work: (ownerId) =>
      deps.planner.reviewRenderedVideo({
        ownerId,
        projectId: body.projectId,
        renderAssetId: body.renderAssetId,
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      }),
  });
}

async function handlePostRenderRepair(
  c: Context<EdgeEnv>,
  deps: EditingPlanRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, PostRenderRepairBodySchema);
  if (body instanceof Response) return body;
  return runHeldProjectAction(c, deps, {
    projectId: body.projectId,
    jobPrefix: "post-render-repair",
    credits: deps.credits?.postRenderRepair ?? DEFAULT_POST_RENDER_REPAIR_CREDITS,
    errorCode: "post_render_repair_failed",
    errorMessage: "Post-render repair planner failed.",
    work: async (ownerId) => {
      const repair = await deps.planner.planRepair({
        ownerId,
        projectId: body.projectId,
        issueIds: body.issueIds,
        baseRev: body.baseRev,
      });
      const deltaBundle = compileSuggestedOpsToBundle({
        bundleId: `repair:${randomUuid()}`,
        baseRev: body.baseRev,
        label: "Post-render repair",
        mode: ExecuteMode.Propose,
        ops: repair.ops,
      });
      return { summary: repair.summary, deltaBundle };
    },
  });
}

export function registerEditingPlanRoutes(app: Hono<EdgeEnv>, deps: EditingPlanRouteDeps): void {
  app.post("/api/ai/editing/analyze-plan", (c) => handleAnalyzePlan(c, deps));
  app.post("/api/ai/editing/apply-suggestion", (c) => handleToggleSuggestion(c, deps, "applied"));
  app.post("/api/ai/editing/undo-suggestion", (c) => handleToggleSuggestion(c, deps, "undone"));
  app.post("/api/ai/editing/post-render-review", (c) => handlePostRenderReview(c, deps));
  app.post("/api/ai/editing/post-render-repair", (c) => handlePostRenderRepair(c, deps));
}
