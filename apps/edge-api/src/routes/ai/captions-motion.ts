import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  applyCaptionTemplate,
  CAPTION_TEMPLATE_IDS,
  createDeltaBundle,
  type DeltaBundle,
  ExecuteMode,
  getCaptionTemplateById,
  MOTION_PACK_IDS,
  msToFlicks,
  nonNegativeFlicks,
  revisionNumber,
  TrackKind,
  TransactionActor,
  TransactionBuilder,
  trackId,
  transactionId,
} from "../../../../../packages/sdk/src/index";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DEFAULT_CAPTION_DESIGN_CREDITS = 1;
export const DEFAULT_MOTION_GRAPHICS_CREDITS = 3;

export interface ICaptionsMotionPort {
  planCaptionDesign(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly prompt: string;
    readonly locale: "ar" | "en";
    readonly availableTemplateIds: readonly string[];
  }): Promise<{
    readonly templateId: (typeof CAPTION_TEMPLATE_IDS)[number];
    readonly direction: "rtl" | "ltr" | "auto";
    readonly highlightColorHex?: string;
    readonly fontSizeScale?: number;
    readonly reason: string;
  }>;
  generateMotionGraphic(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly prompt: string;
    readonly packId: (typeof MOTION_PACK_IDS)[number];
    readonly startMs: number;
    readonly durationMs: number;
  }): Promise<{
    readonly title: string;
    readonly summary: string;
    readonly templateKey: string;
    readonly props: Readonly<Record<string, unknown>>;
  }>;
}

export interface CaptionsMotionRouteDeps {
  readonly port: ICaptionsMotionPort;
  readonly sql: ILedgerSqlExecutor;
  readonly credits?: {
    readonly designPlan?: number;
    readonly motionGraphics?: number;
  };
}

const CaptionDesignPlanBodySchema = z
  .object({
    projectId: z.string().uuid(),
    prompt: z.string().trim().min(1).max(1_000),
    locale: z.enum(["ar", "en"]).default("ar"),
  })
  .strict();

const ApplyCaptionDesignBodySchema = z
  .object({
    projectId: z.string().uuid(),
    baseRev: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
    templateId: z.enum(CAPTION_TEMPLATE_IDS),
    locale: z.enum(["ar", "en"]).default("ar"),
    direction: z.enum(["rtl", "ltr", "auto"]).optional(),
    fontSizeScale: z.number().finite().min(0.5).max(2.0).optional(),
    highlightColorHex: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional(),
    positionYNorm: z.number().finite().min(0.05).max(0.95).optional(),
    captionTrackId: z.string().trim().min(1).max(128).default("captions-main"),
  })
  .strict();

const MotionGraphicsBodySchema = z
  .object({
    projectId: z.string().uuid(),
    baseRev: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
    prompt: z.string().trim().min(1).max(1_500),
    packId: z.enum(MOTION_PACK_IDS).default(MOTION_PACK_IDS[0]),
    startMs: z.number().finite().min(0).max(86_400_000).default(0),
    durationMs: z.number().finite().min(200).max(120_000).default(3_000),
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
    return jsonError(400, "invalid_request", "Captions/motion request payload is invalid.");
  }
  return parsed.data;
}

function buildCaptionTrackBundle(input: {
  readonly baseRev: number;
  readonly captionTrackId: string;
  readonly label: string;
}): DeltaBundle {
  const rev = revisionNumber(input.baseRev);
  const id = transactionId(`caption-design:${randomUuid()}`);
  const builder = new TransactionBuilder({
    txId: id,
    baseRev: rev,
    provenance: { actor: TransactionActor.Agent, label: input.label },
  });
  builder.addTrack(trackId(input.captionTrackId), TrackKind.Caption, "Captions");
  return createDeltaBundle({
    bundleId: id,
    baseRev: rev,
    mode: ExecuteMode.Propose,
    transactions: [builder.build()],
  });
}

async function handleCaptionDesignPlan(
  c: Context<EdgeEnv>,
  deps: CaptionsMotionRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, CaptionDesignPlanBodySchema);
  if (body instanceof Response) return body;

  const cost = deps.credits?.designPlan ?? DEFAULT_CAPTION_DESIGN_CREDITS;
  const jobId = `caption-plan:${ownerId}:${randomUuid()}`;
  const reserved = await reserveCredits(deps.sql, { userId: ownerId, jobId, credits: cost });
  if (!reserved.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits for caption design plan.");
  }
  try {
    const plan = await deps.port.planCaptionDesign({
      ownerId,
      projectId: body.projectId,
      prompt: body.prompt,
      locale: body.locale,
      availableTemplateIds: CAPTION_TEMPLATE_IDS,
    });
    const template = getCaptionTemplateById(plan.templateId);
    if (template === undefined) {
      await settleOrReleaseCredits(deps.sql, { userId: ownerId, jobId, action: "release" });
      return jsonError(502, "invalid_caption_template", "Planner returned an unknown template.");
    }
    const applied = applyCaptionTemplate(plan.templateId, {
      locale: body.locale,
      direction: plan.direction,
      ...(plan.fontSizeScale !== undefined ? { fontSizeScale: plan.fontSizeScale } : {}),
      ...(plan.highlightColorHex !== undefined
        ? { highlightColorHex: plan.highlightColorHex }
        : {}),
    });
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId,
      action: "settle",
      actualCredits: cost,
    });
    return jsonResponse(200, {
      plan,
      template,
      appliedStyle: applied,
      creditsCharged: cost,
    });
  } catch {
    await settleOrReleaseCredits(deps.sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(502, "caption_design_failed", "Caption design planner failed.");
  }
}

async function handleApplyCaptionDesign(c: Context<EdgeEnv>): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, ApplyCaptionDesignBodySchema);
  if (body instanceof Response) return body;

  const applied = applyCaptionTemplate(body.templateId, {
    locale: body.locale,
    ...(body.direction !== undefined ? { direction: body.direction } : {}),
    ...(body.fontSizeScale !== undefined ? { fontSizeScale: body.fontSizeScale } : {}),
    ...(body.highlightColorHex !== undefined ? { highlightColorHex: body.highlightColorHex } : {}),
    ...(body.positionYNorm !== undefined ? { positionYNorm: body.positionYNorm } : {}),
  });
  const deltaBundle = buildCaptionTrackBundle({
    baseRev: body.baseRev,
    captionTrackId: body.captionTrackId,
    label: `Apply caption template ${body.templateId}`,
  });
  return jsonResponse(200, { appliedStyle: applied, deltaBundle });
}

async function handleMotionGraphics(
  c: Context<EdgeEnv>,
  deps: CaptionsMotionRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, MotionGraphicsBodySchema);
  if (body instanceof Response) return body;

  const cost = deps.credits?.motionGraphics ?? DEFAULT_MOTION_GRAPHICS_CREDITS;
  const jobId = `motion-graphics:${ownerId}:${randomUuid()}`;
  const reserved = await reserveCredits(deps.sql, { userId: ownerId, jobId, credits: cost });
  if (!reserved.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits for motion graphics.");
  }
  try {
    const generated = await deps.port.generateMotionGraphic({
      ownerId,
      projectId: body.projectId,
      prompt: body.prompt,
      packId: body.packId,
      startMs: body.startMs,
      durationMs: body.durationMs,
    });
    const startFlicks = nonNegativeFlicks(msToFlicks(body.startMs));
    const durationFlicksVal = Math.max(1, msToFlicks(body.durationMs));
    const id = transactionId(`motion:${randomUuid()}`);
    const rev = revisionNumber(body.baseRev);
    const builder = new TransactionBuilder({
      txId: id,
      baseRev: rev,
      provenance: { actor: TransactionActor.Agent, label: generated.title },
    });
    builder.addTrack(trackId(`mg-${body.packId}`), TrackKind.Overlay, generated.title);
    const deltaBundle = createDeltaBundle({
      bundleId: id,
      baseRev: rev,
      mode: ExecuteMode.Propose,
      transactions: [builder.build()],
    });
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId,
      action: "settle",
      actualCredits: cost,
    });
    return jsonResponse(200, {
      motionGraphic: {
        ...generated,
        packId: body.packId,
        startFlicks,
        durationFlicks: durationFlicksVal,
      },
      deltaBundle,
      creditsCharged: cost,
    });
  } catch {
    await settleOrReleaseCredits(deps.sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(502, "motion_graphics_failed", "Motion graphics generator failed.");
  }
}

export function registerCaptionsMotionRoutes(
  app: Hono<EdgeEnv>,
  deps: CaptionsMotionRouteDeps,
): void {
  app.post("/api/ai/captions/design-plan", (c) => handleCaptionDesignPlan(c, deps));
  app.post("/api/ai/captions/apply-design", (c) => handleApplyCaptionDesign(c));
  app.post("/api/ai/motion-graphics", (c) => handleMotionGraphics(c, deps));
}
