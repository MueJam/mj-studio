import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DEFAULT_COMPAT_CHAT_CREDITS = 1;

export interface IAiCompatPort {
  chat(input: {
    readonly ownerId: string;
    readonly messages: readonly {
      readonly role: "system" | "user" | "assistant";
      readonly content: string;
    }[];
    readonly temperature?: number;
  }): Promise<{ readonly content: string; readonly usageTokens?: number }>;
  demo(input: {
    readonly ownerId: string;
    readonly prompt: string;
  }): Promise<{ readonly reply: string; readonly demo: true }>;
}

export interface AiCompatRouteDeps {
  readonly port: IAiCompatPort;
  readonly sql: ILedgerSqlExecutor;
  readonly credits?: { readonly chat?: number };
}

const ChatMessageSchema = z
  .object({
    role: z.enum(["system", "user", "assistant"]),
    content: z.string().trim().min(1).max(20_000),
  })
  .strict();

const KimiBodySchema = z
  .object({
    messages: z.array(ChatMessageSchema).min(1).max(40),
    temperature: z.number().finite().min(0).max(2).optional(),
  })
  .strict();

const AiDemoBodySchema = z
  .object({
    prompt: z.string().trim().min(1).max(1_000),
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
    return jsonError(400, "invalid_request", "AI compat request payload is invalid.");
  }
  return parsed.data;
}

async function handleKimi(c: Context<EdgeEnv>, deps: AiCompatRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, KimiBodySchema);
  if (body instanceof Response) return body;

  const cost = deps.credits?.chat ?? DEFAULT_COMPAT_CHAT_CREDITS;
  const jobId = `ai-compat:${ownerId}:${randomUuid()}`;
  const reserved = await reserveCredits(deps.sql, { userId: ownerId, jobId, credits: cost });
  if (!reserved.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits for AI request.");
  }
  try {
    const result = await deps.port.chat({
      ownerId,
      messages: body.messages,
      ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
    });
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId,
      action: "settle",
      actualCredits: cost,
    });
    return jsonResponse(200, { ...result, creditsCharged: cost });
  } catch {
    await settleOrReleaseCredits(deps.sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(502, "ai_compat_failed", "AI compat provider is unavailable.");
  }
}

async function handleAiDemo(c: Context<EdgeEnv>, deps: AiCompatRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, AiDemoBodySchema);
  if (body instanceof Response) return body;
  try {
    const result = await deps.port.demo({ ownerId, prompt: body.prompt });
    return jsonResponse(200, result);
  } catch {
    return jsonError(502, "ai_demo_failed", "AI demo provider is unavailable.");
  }
}

export function registerAiCompatRoutes(app: Hono<EdgeEnv>, deps: AiCompatRouteDeps): void {
  app.post("/api/kimi", (c) => handleKimi(c, deps));
  app.post("/api/ai-demo", (c) => handleAiDemo(c, deps));
}
