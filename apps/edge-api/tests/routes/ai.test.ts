import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import { registerAiRoutes } from "../../src/routes/ai";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";

function aiPost(body: unknown, cookie?: string): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: TEST_APP_ORIGIN,
  };
  if (cookie !== undefined) headers.cookie = cookie;
  return new Request(`${TEST_APP_ORIGIN}/api/ai/code-mode/plan`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const MODEL_PLAN = {
  title: "3D Title",
  summary: "Spinning cube title",
  planMarkdown:
    "# AI Plan — 3D Title\n\n## What I will build\n- Spinning cube\n\n**Approve & build** to continue.",
  script:
    'createDeltaBundle({ bundleId: transactionId("b"), baseRev: revisionNumber(0), mode: ExecuteMode.Propose, transactions: [], components: [] });',
};

describe("POST /api/ai/code-mode/plan", () => {
  it("requires authentication, calls the configured provider and returns validated plan JSON", async () => {
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({ config: secCfg, nowFn: clock.now });
    let seenUrl = "";
    let seenBody = "";
    registerAiRoutes(app, {
      apiKey: "test-key",
      baseUrl: "https://ai.example.test/v1",
      model: "test-model",
      timeoutMs: 5_000,
      fetchImpl: async (url, init) => {
        seenUrl = String(url);
        seenBody = String(init?.body ?? "");
        return Response.json({
          choices: [{ message: { content: JSON.stringify(MODEL_PLAN) } }],
        });
      },
    });

    const denied = await app.fetch(aiPost({ prompt: "Make a 3D title" }));
    expect(denied.status).toBe(401);

    const cookie = await createAccessCookieHeader(secCfg, {
      sub: "11111111-1111-4111-8111-111111111111",
      nowMs: clock.now(),
    });
    const ok = await app.fetch(aiPost({ prompt: "Make a 3D title", context: "1280x720" }, cookie));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual(MODEL_PLAN);
    expect(seenUrl).toBe("https://ai.example.test/v1/chat/completions");
    expect(seenBody).toContain("test-model");
    expect(seenBody).toContain("Make a 3D title");
  });

  it("rejects invalid requests and provider failures with clean errors", async () => {
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({ config: secCfg });
    registerAiRoutes(app, {
      apiKey: "test-key",
      baseUrl: "https://ai.example.test/v1",
      model: "test-model",
      fetchImpl: async () => new Response("nope", { status: 500 }),
    });
    const cookie = await createAccessCookieHeader(secCfg, {
      sub: "11111111-1111-4111-8111-111111111111",
      nowMs: Date.now(),
    });
    const invalid = await app.fetch(aiPost({ prompt: "" }, cookie));
    expect(invalid.status).toBe(400);
    const upstream = await app.fetch(aiPost({ prompt: "Build a title" }, cookie));
    expect(upstream.status).toBe(502);
    expect(await upstream.json()).toMatchObject({ error: { code: "ai_unavailable" } });
  });
});
