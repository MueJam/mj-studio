import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  GRAPHQL_PUBLIC_ROUTES,
  measureGraphqlDepth,
  registerGraphqlProxyRoutes,
} from "../../src/routes/graphql";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "../security/helpers";

const JWT_SECRET = "test-hasura-hs256-jwt-secret-key-at-least-32-chars";

function graphqlPost(body: unknown, cookie?: string): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: TEST_APP_ORIGIN,
  };
  if (cookie !== undefined) headers.cookie = cookie;
  return new Request(`${TEST_APP_ORIGIN}/api/graphql`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("POST /api/graphql default-deny Hasura proxy", () => {
  it("measures GraphQL brace depth ignoring strings and comments", () => {
    expect(measureGraphqlDepth("query A { recipes { id } }")).toBe(2);
    expect(measureGraphqlDepth('query A { # {{{}}\n recipes(q: "{{{{") { id } }')).toBe(2);
    expect(measureGraphqlDepth("query Bad { a { b")).toBe(-1);
    expect(measureGraphqlDepth("query TooDeep { a { b { c { d { e { f { g } } } } } } }")).toBe(7);
  });

  it("allows anonymous published recipes only and blocks non-allowlisted ops with 401", async () => {
    const seenHeaders: Record<string, string>[] = [];
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({
      config: secCfg,
      nowFn: clock.now,
      extraPublicRoutes: GRAPHQL_PUBLIC_ROUTES,
    });
    registerGraphqlProxyRoutes(app, {
      hasuraEndpoint: "https://graphql.muejam.com/v1/graphql",
      hasuraJwtSecret: JWT_SECRET,
      accessTokenSigningKey: secCfg.sessionSigningKey,
      nowFn: clock.now,
      fetchImpl: async (_url, init) => {
        seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
        return Response.json({ data: { recipes: [] } });
      },
    });

    const deniedAnon = await app.fetch(
      graphqlPost({
        operationName: "ListMyProjects",
        query: "query ListMyProjects { projects { id } }",
      }),
    );
    expect(deniedAnon.status).toBe(401);
    expect(seenHeaders).toHaveLength(0);

    const okAnon = await app.fetch(
      graphqlPost({
        operationName: "ListPublishedRecipes",
        query: "query ListPublishedRecipes { recipes { id slug } }",
      }),
    );
    expect(okAnon.status).toBe(200);
    expect(seenHeaders[0]?.["x-hasura-role"]).toBe("anonymous");
    expect(seenHeaders[0]?.["x-hasura-admin-secret"]).toBeUndefined();
  });

  it("mints short-lived HS256 Hasura JWT claims for authenticated allowlisted ops and blocks depth/introspection", async () => {
    let capturedAuth = "";
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({
      config: secCfg,
      nowFn: clock.now,
      extraPublicRoutes: GRAPHQL_PUBLIC_ROUTES,
    });
    registerGraphqlProxyRoutes(app, {
      hasuraEndpoint: "https://graphql.muejam.com/v1/graphql",
      hasuraJwtSecret: JWT_SECRET,
      accessTokenSigningKey: secCfg.sessionSigningKey,
      nowFn: clock.now,
      fetchImpl: async (_url, init) => {
        const h = (init?.headers ?? {}) as Record<string, string>;
        capturedAuth = h.authorization ?? "";
        return Response.json({ data: { projects: [] } });
      },
    });
    const cookie = await createAccessCookieHeader(secCfg, {
      sub: TEST_USER_ID,
      nowMs: clock.now(),
    });

    const introspection = await app.fetch(
      graphqlPost(
        {
          operationName: "ListPublishedRecipes",
          query: "query ListPublishedRecipes { __schema { types { name } } }",
        },
        cookie,
      ),
    );
    expect(introspection.status).toBe(403);

    const tooDeep = await app.fetch(
      graphqlPost(
        {
          operationName: "ListMyProjects",
          query: "query ListMyProjects { a { b { c { d { e { f { g } } } } } } }",
        },
        cookie,
      ),
    );
    expect(tooDeep.status).toBe(400);

    const unknownOp = await app.fetch(
      graphqlPost(
        { operationName: "DeleteEverything", query: "mutation DeleteEverything { ok }" },
        cookie,
      ),
    );
    expect(unknownOp.status).toBe(403);

    const ok = await app.fetch(
      graphqlPost(
        { operationName: "ListMyProjects", query: "query ListMyProjects { projects { id } }" },
        cookie,
      ),
    );
    expect(ok.status).toBe(200);
    expect(capturedAuth.startsWith("Bearer ")).toBe(true);
    const payloadB64 = capturedAuth.slice(7).split(".")[1] ?? "";
    const decoded = JSON.parse(atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/"))) as {
      "https://hasura.io/jwt/claims": {
        "x-hasura-user-id": string;
        "x-hasura-default-role": string;
      };
    };
    expect(decoded["https://hasura.io/jwt/claims"]["x-hasura-user-id"]).toBe(TEST_USER_ID);
    expect(decoded["https://hasura.io/jwt/claims"]["x-hasura-default-role"]).toBe("user");
  });
});
