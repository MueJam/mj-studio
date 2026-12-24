import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import type { z } from "zod";
import {
  AnalyzeAssetRequestSchema,
  AnalyzeReferenceVideoRequestSchema,
  buildSceneImageIntent,
  buildVoiceoverIntent,
  CreativePlanRequestSchema,
  type ICreativeBrainPlanner,
  type ISceneDirectorAnalyzer,
  normalizeCreativePlan,
  SceneImageIntentRequestSchema,
  VoiceoverIntentRequestSchema,
} from "../../../../../packages/ai/src/director/index";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DEFAULT_DIRECTOR_PLAN_CREDITS = 5;
export const DEFAULT_DIRECTOR_IMAGE_CREDITS = 2;
export const DEFAULT_DIRECTOR_VOICEOVER_CREDITS = 2;

export interface DirectorVoiceDto {
  readonly voiceId: string;
  readonly provider: "elevenlabs" | "muejam";
  readonly displayNameAr: string;
  readonly displayNameEn: string;
  readonly dialect: string;
  readonly gender: "male" | "female" | "neutral";
  readonly styleTags: readonly string[];
  readonly isActive: boolean;
}

export interface IDirectorVoiceCatalogPort {
  listActiveVoices(): Promise<readonly DirectorVoiceDto[]>;
}

export interface IDirectorImageGenPort {
  generateSceneImage(
    ownerId: string,
    input: z.infer<typeof SceneImageIntentRequestSchema>,
  ): Promise<{
    readonly assetId: string;
    readonly url?: string;
    readonly widthPx: number;
    readonly heightPx: number;
  }>;
}

export interface IDirectorVoiceoverPort {
  generateVoiceover(
    ownerId: string,
    input: z.infer<typeof VoiceoverIntentRequestSchema>,
  ): Promise<{
    readonly assetId: string;
    readonly durationFlicks: number;
    readonly mimeType: string;
  }>;
}

export interface DirectorRouteDeps {
  readonly voices: IDirectorVoiceCatalogPort;
  readonly analyzer: ISceneDirectorAnalyzer;
  readonly planner: ICreativeBrainPlanner;
  readonly imageGen: IDirectorImageGenPort;
  readonly voiceover: IDirectorVoiceoverPort;
  readonly sql: ILedgerSqlExecutor;
  readonly credits?: {
    readonly plan?: number;
    readonly image?: number;
    readonly voiceover?: number;
  };
}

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
    return jsonError(400, "invalid_request", "Director request payload is invalid.");
  }
  return parsed.data;
}

async function withCreditReservation<T>(
  sql: ILedgerSqlExecutor,
  ownerId: string,
  jobId: string,
  credits: number,
  action: () => Promise<T>,
  errorCode: string,
): Promise<Response> {
  const reserved = await reserveCredits(sql, { userId: ownerId, jobId, credits });
  if (!reserved.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits for director action.");
  }
  try {
    const result = await action();
    await settleOrReleaseCredits(sql, {
      userId: ownerId,
      jobId,
      action: "settle",
      actualCredits: credits,
    });
    return jsonResponse(200, result);
  } catch {
    await settleOrReleaseCredits(sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(502, errorCode, "Scene Director provider failed.");
  }
}

async function handleVoices(c: Context<EdgeEnv>, deps: DirectorRouteDeps): Promise<Response> {
  getOwnerId(c);
  try {
    const voices = await deps.voices.listActiveVoices();
    return jsonResponse(200, { voices });
  } catch {
    return jsonError(502, "voices_unavailable", "Voice catalog is unavailable.");
  }
}

async function handleAnalyzeAsset(c: Context<EdgeEnv>, deps: DirectorRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, AnalyzeAssetRequestSchema);
  if (parsed instanceof Response) return parsed;
  try {
    const analysis = await deps.analyzer.analyzeAsset(ownerId, parsed);
    return jsonResponse(200, { analysis });
  } catch {
    return jsonError(502, "analysis_failed", "Asset analysis failed.");
  }
}

async function handleAnalyzeReference(
  c: Context<EdgeEnv>,
  deps: DirectorRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, AnalyzeReferenceVideoRequestSchema);
  if (parsed instanceof Response) return parsed;
  try {
    const analysis = await deps.analyzer.analyzeReferenceVideo(ownerId, parsed);
    return jsonResponse(200, { analysis });
  } catch {
    return jsonError(502, "analysis_failed", "Reference video analysis failed.");
  }
}

async function handleGeneratePlan(c: Context<EdgeEnv>, deps: DirectorRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, CreativePlanRequestSchema);
  if (parsed instanceof Response) return parsed;
  const cost = deps.credits?.plan ?? DEFAULT_DIRECTOR_PLAN_CREDITS;
  const jobId = `dir-plan:${randomUuid()}`;
  return withCreditReservation(
    deps.sql,
    ownerId,
    jobId,
    cost,
    async () => {
      const draft = await deps.planner.plan(parsed);
      return { plan: normalizeCreativePlan(draft) };
    },
    "planner_failed",
  );
}

async function handleGenerateSceneImage(
  c: Context<EdgeEnv>,
  deps: DirectorRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, SceneImageIntentRequestSchema);
  if (parsed instanceof Response) return parsed;
  let intent: ReturnType<typeof buildSceneImageIntent>;
  try {
    intent = buildSceneImageIntent(parsed);
  } catch (err) {
    if (err instanceof RangeError) {
      return jsonError(400, "invalid_intent", err.message);
    }
    throw err;
  }
  const cost = deps.credits?.image ?? DEFAULT_DIRECTOR_IMAGE_CREDITS;
  const jobId = `dir-img:${randomUuid()}`;
  return withCreditReservation(
    deps.sql,
    ownerId,
    jobId,
    cost,
    async () => {
      const output = await deps.imageGen.generateSceneImage(ownerId, parsed);
      return { intent, output };
    },
    "image_generation_failed",
  );
}

async function handleGenerateVoiceover(
  c: Context<EdgeEnv>,
  deps: DirectorRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, VoiceoverIntentRequestSchema);
  if (parsed instanceof Response) return parsed;
  let intent: ReturnType<typeof buildVoiceoverIntent>;
  try {
    intent = buildVoiceoverIntent(parsed);
  } catch (err) {
    if (err instanceof RangeError) {
      return jsonError(400, "invalid_intent", err.message);
    }
    throw err;
  }
  const cost = deps.credits?.voiceover ?? DEFAULT_DIRECTOR_VOICEOVER_CREDITS;
  const jobId = `dir-vo:${randomUuid()}`;
  return withCreditReservation(
    deps.sql,
    ownerId,
    jobId,
    cost,
    async () => {
      const output = await deps.voiceover.generateVoiceover(ownerId, parsed);
      return { intent, output };
    },
    "voiceover_generation_failed",
  );
}

/** Register Scene Director catalog, analysis, plan, image, and voiceover endpoints. */
export function registerDirectorRoutes(app: Hono<EdgeEnv>, deps: DirectorRouteDeps): void {
  app.get("/api/ai/director/voices", (c) => handleVoices(c, deps));
  app.post("/api/ai/director/analyze-asset", (c) => handleAnalyzeAsset(c, deps));
  app.post("/api/ai/director/analyze-reference-video", (c) => handleAnalyzeReference(c, deps));
  app.post("/api/ai/director/generate-plan", (c) => handleGeneratePlan(c, deps));
  app.post("/api/ai/director/generate-scene-image", (c) => handleGenerateSceneImage(c, deps));
  app.post("/api/ai/director/generate-voiceover", (c) => handleGenerateVoiceover(c, deps));
}
