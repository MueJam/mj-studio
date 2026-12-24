import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../../src/auth/config";
import { createEdgeSecurityApp } from "../../../src/middleware/security-pipeline";
import { GRAPHQL_PUBLIC_ROUTES, registerGraphqlProxyRoutes } from "../../../src/routes/graphql";
import {
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "../../security/helpers";

const JWT_SECRET = "test-hasura-hs256-jwt-secret-key-at-least-32-chars";

describe("Hasura GraphQL proxy with Better Auth session resolver", () => {
  it("authenticates allowlisted operations from a Better Auth session and mints Hasura JWT claims", async () => {
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({
      config: secCfg,
      nowFn: clock.now,
      extraPublicRoutes: GRAPHQL_PUBLIC_ROUTES,
    });
    let capturedAuth = "";
    let resolverCalls = 0;
    registerGraphqlProxyRoutes(app, {
      hasuraEndpoint: "https://graphql.muejam.com/v1/graphql",
      hasuraJwtSecret: JWT_SECRET,
      nowFn: clock.now,
      resolveSession: async () => {
        resolverCalls += 1;
        return { sub: TEST_USER_ID, sid: "22222222-2222-4222-8222-222222222222" };
      },
      fetchImpl: async (_url, init) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        capturedAuth = headers.authorization ?? "";
        return Response.json({ data: { projects: [] } });
      },
    });

    const request = new Request(`${TEST_APP_ORIGIN}/api/graphql`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: TEST_APP_ORIGIN },
      body: JSON.stringify({
        operationName: "ListMyProjects",
        query: "query ListMyProjects { projects { id } }",
      }),
    });
    const response = await app.fetch(request);
    expect(response.status).toBe(200);
    expect(resolverCalls).toBe(1);
    expect(capturedAuth.startsWith("Bearer ")).toBe(true);
    const payload = JSON.parse(atob(capturedAuth.split(".")[1] ?? "")) as Record<string, unknown>;
    const claims = payload["https://hasura.io/jwt/claims"] as Record<string, unknown>;
    expect(claims["x-hasura-user-id"]).toBe(TEST_USER_ID);
    expect(claims["x-hasura-default-role"]).toBe("user");
  });
});
