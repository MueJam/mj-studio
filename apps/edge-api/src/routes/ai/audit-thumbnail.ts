import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  getThumbnailPresetById,
  THUMBNAIL_PRESET_IDS,
} from "../../../../../packages/sdk/src/index";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DEFAULT_AUDIT_CREDITS = 2;
export const DEFAULT_REWRITE_CREDITS = 2;
export const DEFAULT_THUMBNAIL_BRIEF_CREDITS = 1;

export interface IAuditThumbnailPort {
  analyzeTranscript(input: {
    readonly ownerId: string;
    readonly transcript: string;
    readonly locale: "ar" | "en";
  }): Promise<{
    readonly hookScore: number;
    readonly pacingScore: number;
    readonly highlights: readonly string[];
    readonly recommendations: readonly string[];
  }>;
  contentAudit(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly transcript: string;
    readonly title?: string;
    readonly locale: "ar" | "en";
  }): Promise<{
    readonly auditId: string;
    readonly overallScore: number;
    readonly findings: readonly {
      readonly category: string;
      readonly severity: "low" | "medium" | "high";
      readonly message: string;
    }[];
  }>;
  rewriteScript(input: {
    readonly ownerId: string;
    readonly script: string;
    readonly goal: string;
    readonly locale: "ar" | "en";
  }): Promise<{
    readonly rewrittenScript: string;
    readonly changesSummary: string;
  }>;
  generateThumbnailBrief(input: {
    readonly ownerId: string;
    readonly title: string;
    readonly summary: string;
    readonly presetId: (typeof THUMBNAIL_PRESET_IDS)[number];
    readonly locale: "ar" | "en";
  }): Promise<{
    readonly headline: string;
    readonly visualConcept: string;
    readonly colorPaletteHex: readonly string[];
    readonly imagePrompt: string;
  }>;
}

export interface AuditFeedbackRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly auditId: string;
  readonly rating: "helpful" | "not_helpful";
  readonly note: string | null;
  readonly createdAtMs: number;
}

export interface IAuditFeedbackRepo {
  record(input: {
    readonly ownerId: string;
    readonly auditId: string;
    readonly rating: "helpful" | "not_helpful";
    readonly note: string | null;
  }): Promise<AuditFeedbackRecord>;
}

export interface AuditThumbnailRouteDeps {
  readonly port: IAuditThumbnailPort;
  readonly feedbackRepo: IAuditFeedbackRepo;
  readonly sql: ILedgerSqlExecutor;
  readonly credits?: {
    readonly contentAudit?: number;
    readonly rewriteScript?: number;
    readonly thumbnailBrief?: number;
  };
}

const AnalyzeTranscriptBodySchema = z
  .object({
    transcript: z.string().trim().min(1).max(40_000),
    locale: z.enum(["ar", "en"]).default("ar"),
  })
  .strict();

const ContentAuditBodySchema = z
  .object({
    projectId: z.string().uuid(),
    transcript: z.string().trim().min(1).max(40_000),
    title: z.string().trim().max(200).optional(),
    locale: z.enum(["ar", "en"]).default("ar"),
  })
  .strict();

const AuditFeedbackBodySchema = z
  .object({
    auditId: z.string().trim().min(1).max(128),
    rating: z.enum(["helpful", "not_helpful"]),
    note: z.string().trim().max(1_000).optional(),
  })
  .strict();

const RewriteScriptBodySchema = z
  .object({
    script: z.string().trim().min(1).max(30_000),
    goal: z.string().trim().min(1).max(1_000),
    locale: z.enum(["ar", "en"]).default("ar"),
  })
  .strict();

const ThumbnailBriefBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    summary: z.string().trim().min(1).max(4_000),
    presetId: z.enum(THUMBNAIL_PRESET_IDS).default("youtube-landscape"),
    locale: z.enum(["ar", "en"]).default("ar"),
  })
  .strict();

function parseJsonBody<T>(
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
    return jsonError(400, "invalid_request", "Audit/thumbnail request payload is invalid.");
  }
  return parsed.data;
}

async function runBilled<T>(
  sql: ILedgerSqlExecutor,
  ownerId: string,
  prefix: string,
  cost: number,
  work: () => Promise<T>,
  errorCode: string,
  errorMessage: string,
): Promise<Response> {
  const jobId = `${prefix}:${ownerId}:${randomUuid()}`;
  const reserved = await reserveCredits(sql, { userId: ownerId, jobId, credits: cost });
  if (!reserved.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits for this operation.");
  }
  try {
    const result = await work();
    await settleOrReleaseCredits(sql, {
      userId: ownerId,
      jobId,
      action: "settle",
      actualCredits: cost,
    });
    return jsonResponse(200, { ...result, creditsCharged: cost });
  } catch {
    await settleOrReleaseCredits(sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(502, errorCode, errorMessage);
  }
}

async function handleAnalyzeTranscript(
  c: Context<EdgeEnv>,
  deps: AuditThumbnailRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, AnalyzeTranscriptBodySchema);
  if (body instanceof Response) return body;
  try {
    const analysis = await deps.port.analyzeTranscript({ ownerId, ...body });
    return jsonResponse(200, analysis);
  } catch {
    return jsonError(502, "transcript_analysis_failed", "Transcript analysis provider failed.");
  }
}

async function handleContentAudit(
  c: Context<EdgeEnv>,
  deps: AuditThumbnailRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, ContentAuditBodySchema);
  if (body instanceof Response) return body;
  const cost = deps.credits?.contentAudit ?? DEFAULT_AUDIT_CREDITS;
  return runBilled(
    deps.sql,
    ownerId,
    "content-audit",
    cost,
    () =>
      deps.port.contentAudit({
        ownerId,
        projectId: body.projectId,
        transcript: body.transcript,
        ...(body.title !== undefined ? { title: body.title } : {}),
        locale: body.locale,
      }),
    "content_audit_failed",
    "Content audit provider failed.",
  );
}

async function handleAuditFeedback(
  c: Context<EdgeEnv>,
  deps: AuditThumbnailRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, AuditFeedbackBodySchema);
  if (body instanceof Response) return body;
  try {
    const feedback = await deps.feedbackRepo.record({
      ownerId,
      auditId: body.auditId,
      rating: body.rating,
      note: body.note ?? null,
    });
    return jsonResponse(201, { feedback });
  } catch {
    return jsonError(500, "feedback_persist_failed", "Failed to save audit feedback.");
  }
}

async function handleRewriteScript(
  c: Context<EdgeEnv>,
  deps: AuditThumbnailRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, RewriteScriptBodySchema);
  if (body instanceof Response) return body;
  const cost = deps.credits?.rewriteScript ?? DEFAULT_REWRITE_CREDITS;
  return runBilled(
    deps.sql,
    ownerId,
    "rewrite-script",
    cost,
    () => deps.port.rewriteScript({ ownerId, ...body }),
    "script_rewrite_failed",
    "Script rewrite provider failed.",
  );
}

async function handleThumbnailBrief(
  c: Context<EdgeEnv>,
  deps: AuditThumbnailRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, ThumbnailBriefBodySchema);
  if (body instanceof Response) return body;
  const preset = getThumbnailPresetById(body.presetId);
  if (preset === undefined) {
    return jsonError(400, "invalid_preset", "Thumbnail preset is not supported.");
  }
  const cost = deps.credits?.thumbnailBrief ?? DEFAULT_THUMBNAIL_BRIEF_CREDITS;
  return runBilled(
    deps.sql,
    ownerId,
    "thumbnail-brief",
    cost,
    async () => {
      const brief = await deps.port.generateThumbnailBrief({ ownerId, ...body });
      return {
        brief,
        preset: {
          id: preset.id,
          widthPx: preset.widthPx,
          heightPx: preset.heightPx,
          safeZone: preset.safeZone,
        },
      };
    },
    "thumbnail_brief_failed",
    "Thumbnail brief provider failed.",
  );
}

export function registerAuditThumbnailRoutes(
  app: Hono<EdgeEnv>,
  deps: AuditThumbnailRouteDeps,
): void {
  app.post("/api/ai/analyze-transcript", (c) => handleAnalyzeTranscript(c, deps));
  app.post("/api/ai/content-audit", (c) => handleContentAudit(c, deps));
  app.post("/api/ai/audit-feedback", (c) => handleAuditFeedback(c, deps));
  app.post("/api/ai/rewrite-script", (c) => handleRewriteScript(c, deps));
  app.post("/api/ai/thumbnail/brief", (c) => handleThumbnailBrief(c, deps));
}
