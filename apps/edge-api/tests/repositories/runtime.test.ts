import { describe, expect, it } from "vitest";
import { createEdgeRuntime } from "../../src/runtime";
import { createTestEnv } from "../security/helpers";

function runtimeEnv(): Record<string, string> {
  return {
    ...createTestEnv(),
    DATABASE_URL: "postgresql://app:pass@db.muejam.internal:5432/muejam?sslmode=require",
    BETTER_AUTH_SECRET: "test-better-auth-secret-at-least-32-characters",
    RESEND_API_KEY: "re_test",
    AUTH_EMAIL_FROM: "Muejam <auth@muejam.test>",
    WASABI_BUCKET: "muejam-media",
    WASABI_ACCESS_KEY_ID: "access",
    WASABI_SECRET_ACCESS_KEY: "secret",
    HASURA_GRAPHQL_URL: "https://graphql.muejam.com/v1/graphql",
    HASURA_JWT_SECRET: "test-hasura-hs256-jwt-secret-key-at-least-32-chars",
    CRON_SECRET: "test-cron-secret-value-at-least-24-chars",
  };
}

describe("edge runtime composition", () => {
  it("composes hasura, better auth, repositories and storage with default-deny API", async () => {
    const runtime = createEdgeRuntime(runtimeEnv());
    const health = await runtime.app.request("https://studio.muejam.test/api/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, service: "muejam-edge-api" });

    const denied = await runtime.app.request("https://studio.muejam.test/api/projects");
    expect(denied.status).toBe(401);

    const graphql = await runtime.app.request("https://studio.muejam.test/api/graphql", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://studio.muejam.test" },
      body: JSON.stringify({
        operationName: "ListMyProjects",
        query: "query ListMyProjects { projects { id } }",
      }),
    });
    expect(graphql.status).toBe(401);

    const cronUnauthorized = await runtime.app.request(
      "https://studio.muejam.test/api/internal/cron/recover-reservations",
      {
        method: "POST",
        headers: { origin: "https://studio.muejam.test", "x-cron-secret": "wrong-secret" },
      },
    );
    expect(cronUnauthorized.status).toBe(401);
    expect(await cronUnauthorized.json()).toEqual({
      error: {
        code: "unauthorized",
        message: "Invalid cron secret.",
      },
    });
  });
});
