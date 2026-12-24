import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { msToFlicks } from "../../../../../packages/sdk/src/index";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DEFAULT_EDITING_TEXT_CREDITS = 1;

export interface TranscriptSegmentDto {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
}

export interface IEditingTextPort {
  editText(input: {
    readonly ownerId: string;
    readonly text: string;
    readonly instruction: string;
    readonly locale: "ar" | "en";
  }): Promise<{ readonly text: string; readonly summary: string }>;
  correctTranscript(input: {
    readonly ownerId: string;
    readonly segments: readonly TranscriptSegmentDto[];
    readonly locale: "ar" | "en";
  }): Promise<{
    readonly segments: readonly {
      readonly id: string;
      readonly startMs: number;
      readonly endMs: number;
      readonly text: string;
      readonly changed: boolean;
    }[];
  }>;
  suggestEdits(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly prompt: string;
    readonly transcript?: string;
  }): Promise<{
    readonly suggestions: readonly {
      readonly id: string;
      readonly title: string;
      readonly description: string;
      readonly startMs: number;
      readonly durationMs: number;
    }[];
  }>;
  suggestTitles(input: {
    readonly ownerId: string;
    readonly summary: string;
    readonly locale: "ar" | "en";
    readonly count: number;
  }): Promise<{ readonly titles: readonly string[] }>;
}

export interface EditingTextRouteDeps {
  readonly textPort: IEditingTextPort;
  readonly sql: ILedgerSqlExecutor;
  readonly credits?: {
    readonly text?: number;
    readonly correctTranscript?: number;
    readonly suggest?: number;
    readonly suggestTitle?: number;
  };
}

const EditTextBodySchema = z
  .object({
    text: z.string().trim().min(1).max(20_000),
    instruction: z.string().trim().min(1).max(1_000),
    locale: z.enum(["ar", "en"]).default("ar"),
  })
  .strict();

const CorrectTranscriptBodySchema = z
  .object({
    locale: z.enum(["ar", "en"]).default("ar"),
    segments: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(128),
            startMs: z.number().finite().min(0).max(86_400_000),
            endMs: z.number().finite().positive().max(86_400_000),
            text: z.string().trim().min(1).max(2_000),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

const SuggestBodySchema = z
  .object({
    projectId: z.string().uuid(),
    prompt: z.string().trim().min(1).max(2_000),
    transcript: z.string().max(40_000).optional(),
  })
  .strict();

const SuggestTitleBodySchema = z
  .object({
    summary: z.string().trim().min(1).max(4_000),
    locale: z.enum(["ar", "en"]).default("ar"),
    count: z.number().int().min(1).max(10).default(5),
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
    return jsonError(400, "invalid_request", "Editing text request payload is invalid.");
  }
  return parsed.data;
}

async function runBilled<T>(
  sql: ILedgerSqlExecutor,
  ownerId: string,
  prefix: string,
  creditCost: number,
  work: () => Promise<T>,
  errorCode: string,
  errorMessage: string,
): Promise<Response> {
  const jobId = `${prefix}:${ownerId}:${randomUuid()}`;
  const reserved = await reserveCredits(sql, { userId: ownerId, jobId, credits: creditCost });
  if (!reserved.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits for this operation.");
  }
  try {
    const result = await work();
    await settleOrReleaseCredits(sql, {
      userId: ownerId,
      jobId,
      action: "settle",
      actualCredits: creditCost,
    });
    return jsonResponse(200, { ...result, creditsCharged: creditCost });
  } catch {
    await settleOrReleaseCredits(sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(502, errorCode, errorMessage);
  }
}

async function handleEditText(c: Context<EdgeEnv>, deps: EditingTextRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, EditTextBodySchema);
  if (body instanceof Response) return body;
  const cost = deps.credits?.text ?? DEFAULT_EDITING_TEXT_CREDITS;
  return runBilled(
    deps.sql,
    ownerId,
    "editing-text",
    cost,
    () => deps.textPort.editText({ ownerId, ...body }),
    "editing_text_failed",
    "AI text editing provider failed.",
  );
}

async function handleCorrectTranscript(
  c: Context<EdgeEnv>,
  deps: EditingTextRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, CorrectTranscriptBodySchema);
  if (body instanceof Response) return body;
  const cost = deps.credits?.correctTranscript ?? DEFAULT_EDITING_TEXT_CREDITS;
  return runBilled(
    deps.sql,
    ownerId,
    "correct-transcript",
    cost,
    async () => {
      const result = await deps.textPort.correctTranscript({ ownerId, ...body });
      return {
        segments: result.segments.map((seg) => ({
          ...seg,
          startFlicks: msToFlicks(seg.startMs),
          endFlicks: msToFlicks(seg.endMs),
        })),
      };
    },
    "transcript_correction_failed",
    "Transcript correction provider failed.",
  );
}

async function handleSuggest(c: Context<EdgeEnv>, deps: EditingTextRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, SuggestBodySchema);
  if (body instanceof Response) return body;
  const cost = deps.credits?.suggest ?? DEFAULT_EDITING_TEXT_CREDITS;
  return runBilled(
    deps.sql,
    ownerId,
    "editing-suggest",
    cost,
    async () => {
      const result = await deps.textPort.suggestEdits({
        ownerId,
        projectId: body.projectId,
        prompt: body.prompt,
        ...(body.transcript !== undefined ? { transcript: body.transcript } : {}),
      });
      return {
        suggestions: result.suggestions.map((s) => ({
          ...s,
          startFlicks: msToFlicks(s.startMs),
          durationFlicks: Math.max(1, msToFlicks(s.durationMs)),
        })),
      };
    },
    "editing_suggest_failed",
    "Editing suggestion provider failed.",
  );
}

async function handleSuggestTitle(
  c: Context<EdgeEnv>,
  deps: EditingTextRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, SuggestTitleBodySchema);
  if (body instanceof Response) return body;
  const cost = deps.credits?.suggestTitle ?? DEFAULT_EDITING_TEXT_CREDITS;
  return runBilled(
    deps.sql,
    ownerId,
    "editing-title",
    cost,
    () => deps.textPort.suggestTitles({ ownerId, ...body }),
    "title_suggestion_failed",
    "Title suggestion provider failed.",
  );
}

export function registerEditingTextRoutes(app: Hono<EdgeEnv>, deps: EditingTextRouteDeps): void {
  app.post("/api/ai/editing/text", (c) => handleEditText(c, deps));
  app.post("/api/ai/editing/correct-transcript", (c) => handleCorrectTranscript(c, deps));
  app.post("/api/ai/editing/suggest", (c) => handleSuggest(c, deps));
  app.post("/api/ai/editing/suggest-title", (c) => handleSuggestTitle(c, deps));
}
