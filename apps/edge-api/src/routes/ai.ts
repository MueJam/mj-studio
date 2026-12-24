import type { Context, Hono } from "hono";
import { z } from "zod";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

const REQUEST_SCHEMA = z
  .object({
    prompt: z.string().trim().min(1).max(800),
    context: z.string().max(2_000).optional(),
  })
  .strict();

const MODEL_RESPONSE_SCHEMA = z
  .object({
    title: z.string().trim().min(1).max(120),
    summary: z.string().trim().min(1).max(400),
    planMarkdown: z.string().trim().min(20).max(12_000),
    script: z.string().trim().min(20).max(30_000),
  })
  .strict();

const CHAT_RESPONSE_SCHEMA = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().min(1).max(40_000) }),
      }),
    )
    .min(1),
});

const SYSTEM_PROMPT = `You are the Muejam Studio Code Mode planner. Return ONLY strict JSON:
{"title":string,"summary":string,"planMarkdown":string,"script":string}

The script runs in a pure QuickJS sandbox with these globals from @muejam/sdk:
defineComponent, AbsoluteFill, Group, Sequence, Rect, Circle, Line, Path, Text, Image, Video, Audio, ThreeScene, HostWidget, ComponentRef, Keyframes,
interpolate, spring, createDeltaBundle, transactionId, revisionNumber, getSummary, ExecuteMode, mode.
Allowed ThreeScene primitives: box, sphere, plane, torus, cylinder, cone.
The script must end with createDeltaBundle({ bundleId: transactionId("..."), baseRev: revisionNumber(getSummary().revision), mode: mode === "propose" ? ExecuteMode.Propose : ExecuteMode.DryRun, transactions: [], components: [component] });
Never use imports, fetch, eval, DOM, Date, Math.random, or CSS inline styles. Use hex colors only.
planMarkdown must be a clear Markdown plan (title, overview, specs table, component list, animation/effects, approval note) that a creator can review before building.`;

export interface AiPlanDeps {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

async function callProvider(
  deps: AiPlanDeps,
  prompt: string,
  context: string | undefined,
): Promise<unknown> {
  const fetchFn = deps.fetchImpl ?? fetch;
  const endpoint = `${deps.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const userContent =
    context === undefined ? prompt : `Project context:\n${context}\n\nRequest:\n${prompt}`;
  const response = await fetchFn(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${deps.apiKey}`,
    },
    body: JSON.stringify({
      model: deps.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
    }),
    signal: AbortSignal.timeout(deps.timeoutMs ?? 25_000),
  });
  if (!response.ok) throw new Error(`AI provider returned HTTP ${response.status}.`);
  const envelope = CHAT_RESPONSE_SCHEMA.safeParse(await response.json());
  if (!envelope.success) throw new Error("AI provider response is invalid.");
  const content = envelope.data.choices[0]?.message.content ?? "";
  try {
    return JSON.parse(content);
  } catch {
    throw new Error("AI provider returned malformed JSON.");
  }
}

async function handlePlan(c: Context<EdgeEnv>, deps: AiPlanDeps): Promise<Response> {
  getOwnerId(c);
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = REQUEST_SCHEMA.safeParse(raw);
  if (!parsed.success) return jsonError(400, "invalid_request", "AI plan request is invalid.");
  let modelOutput: unknown;
  try {
    modelOutput = await callProvider(deps, parsed.data.prompt, parsed.data.context);
  } catch {
    return jsonError(502, "ai_unavailable", "AI provider is unavailable.");
  }
  const result = MODEL_RESPONSE_SCHEMA.safeParse(modelOutput);
  if (!result.success || !result.data.script.includes("createDeltaBundle(")) {
    return jsonError(502, "ai_invalid_plan", "AI provider returned an invalid plan.");
  }
  return jsonResponse(200, result.data);
}

/** Protected AI planning endpoint; requires AI_API_KEY + AI_MODEL in the runtime env. */
export function registerAiRoutes(app: Hono<EdgeEnv>, deps: AiPlanDeps): void {
  app.post("/api/ai/code-mode/plan", (c) => handlePlan(c, deps));
}
