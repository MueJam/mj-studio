import { describe, expect, it, vi } from "vitest";
import { issueAccessToken } from "../../src/auth/access-token";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { ACCESS_COOKIE_NAME } from "../../src/auth/cookies";
import { createFixedWindowRateLimiter } from "../../src/middleware/rate-limit";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "./helpers";

async function buildAuthTestApp(options: { recipeLimit?: number } = {}) {
  const clock = createTestClock();
  const config = loadEdgeSecurityConfig(createTestEnv());
  const calls = { projects: 0, audio: 0, assetProxy: 0, voicePreview: 0, billing: 0 };
  const rateLimiter = createFixedWindowRateLimiter({
    limit: options.recipeLimit ?? 2,
    windowMs: 60_000,
    nowFn: clock.now,
  });
  const app = createEdgeSecurityApp({ config, nowFn: clock.now, rateLimiter });
  app.get("/api/projects", (c) => {
    calls.projects++;
    return c.json({ ok: true, sub: c.get("auth").sub });
  });
  app.get("/api/audio", (c) => {
    calls.audio++;
    return c.json({ ok: true });
  });
  app.get("/api/asset-proxy", (c) => {
    calls.assetProxy++;
    return c.json({ ok: true });
  });
  app.get("/api/voice/preview", (c) => {
    calls.voicePreview++;
    return c.json({ ok: true });
  });
  app.post("/api/billing/checkout", (c) => {
    calls.billing++;
    return c.json({ ok: true });
  });
  app.get("/api/recipes/:slug", (c) => c.json({ slug: c.get("publicRecipeSlug") }));
  app.get("/api/recipes/:slug/extra", (c) => c.json({ ok: true }));
  app.post("/api/recipes/:slug", (c) => c.json({ ok: true }));
  app.get("/api", (c) => c.json({ ok: true }));
  const request = (path: string, init: RequestInit = {}) =>
    app.fetch(new Request(`${TEST_APP_ORIGIN}${path}`, init));
  return { app, clock, config, calls, request };
}

describe("default-deny authentication", () => {
  it("returns 401 for every unauthenticated protected route without executing handlers", async () => {
    const { request, calls } = await buildAuthTestApp();
    const cases: Array<[string, string]> = [
      ["GET", "/api/projects"],
      ["GET", "/api/audio"],
      ["GET", "/api/asset-proxy"],
      ["GET", "/api/voice/preview"],
      ["POST", "/api/billing/checkout"],
      ["GET", "/api/recipes/not-valid-slug/extra"],
      ["POST", "/api/recipes/public-recipe"],
      ["GET", "/api"],
    ];
    for (const [method, path] of cases) {
      const response = await request(path, { method });
      expect(response.status, `${method} ${path}`).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({ error: { code: "unauthorized" } });
    }
    expect(calls).toEqual({ projects: 0, audio: 0, assetProxy: 0, voicePreview: 0, billing: 0 });
  });

  it("accepts valid access cookies and rejects tampered, expired, duplicate, or header tokens", async () => {
    const { request, config, clock } = await buildAuthTestApp();
    const cookie = await createAccessCookieHeader(config, { nowMs: clock.now() });

    const ok = await request("/api/projects", { headers: { cookie } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, sub: TEST_USER_ID });

    const tampered = await request("/api/projects", {
      headers: { cookie: cookie.replace(/.$/, (char) => (char === "A" ? "B" : "A")) },
    });
    expect(tampered.status).toBe(401);

    const token = cookie.slice(cookie.indexOf("=") + 1);
    const expiredToken = await issueAccessToken({
      sub: TEST_USER_ID,
      sid: "22222222-2222-4222-8222-222222222222",
      signingKey: config.sessionSigningKey,
      nowMs: clock.now() - 901_000,
      ttlSec: 900,
    });
    const expired = await request("/api/projects", {
      headers: { cookie: `${ACCESS_COOKIE_NAME}=${expiredToken}` },
    });
    expect(expired.status).toBe(401);

    const duplicate = await request("/api/projects", {
      headers: { cookie: `${cookie}; ${ACCESS_COOKIE_NAME}=${token}` },
    });
    expect(duplicate.status).toBe(401);

    const bearer = await request("/api/projects", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(bearer.status).toBe(401);
  });

  it("allows only explicit public routes and rate-limits GET /api/recipes/:slug", async () => {
    const { request, clock } = await buildAuthTestApp({ recipeLimit: 2 });
    const first = await request("/api/recipes/public-recipe");
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ slug: "public-recipe" });
    const second = await request("/api/recipes/public-recipe");
    expect(second.status).toBe(200);

    const limited = await request("/api/recipes/public-recipe");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("40");
    expect(await limited.json()).toMatchObject({ error: { code: "rate_limited" } });

    const otherSlug = await request("/api/recipes/another-recipe");
    expect(otherSlug.status).toBe(200);

    const wrongMethod = await request("/api/recipes/public-recipe", { method: "POST" });
    expect(wrongMethod.status).toBe(401);
    const subpath = await request("/api/recipes/public-recipe/extra");
    expect(subpath.status).toBe(401);
    const trailing = await request("/api/recipes/public-recipe/");
    expect(trailing.status).toBe(401);
    const badSlug = await request("/api/recipes/Bad_Slug");
    expect(badSlug.status).toBe(401);

    clock.advance(60_001);
    const reset = await request("/api/recipes/public-recipe");
    expect(reset.status).toBe(200);
  });

  it("opens extra public routes only when explicitly configured", async () => {
    const clock = createTestClock();
    const config = loadEdgeSecurityConfig(createTestEnv());
    const closedApp = createEdgeSecurityApp({ config, nowFn: clock.now });
    closedApp.post("/api/auth/logout", (c) => c.json({ ok: true }));
    const closed = await closedApp.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/logout`, { method: "POST" }),
    );
    expect(closed.status).toBe(401);

    const openApp = createEdgeSecurityApp({
      config,
      nowFn: clock.now,
      extraPublicRoutes: [{ method: "POST", path: "/api/auth/logout", kind: "auth" }],
    });
    openApp.post("/api/auth/logout", (c) => c.json({ ok: true }));
    const open = await openApp.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: TEST_APP_ORIGIN },
      }),
    );
    expect(open.status).toBe(200);
  });
});

describe("fixed-window rate limiter", () => {
  it("tracks buckets independently and bounds memory", async () => {
    let nowMs = 1_000;
    const limiter = createFixedWindowRateLimiter({
      limit: 1,
      windowMs: 1_000,
      maxBuckets: 2,
      nowFn: () => nowMs,
    });
    const first = await limiter.consume("a");
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(0);
    const second = await limiter.consume("a");
    expect(second.allowed).toBe(false);
    expect(second.retryAfterSec).toBe(1);
    const other = await limiter.consume("b");
    expect(other.allowed).toBe(true);
    const evict = await limiter.consume("c");
    expect(evict.allowed).toBe(true);
    expect(limiter.size()).toBeLessThanOrEqual(2);
    nowMs += 1_500;
    expect((await limiter.consume("a")).allowed).toBe(true);
  });
});

describe("public route registry", () => {
  it("rejects unsafe extra route definitions and matches only exact path/method", async () => {
    const { createPublicRouteRegistry } = await import("../../src/middleware/public-routes");
    expect(() =>
      createPublicRouteRegistry([{ method: "POST", path: "/api/*", kind: "custom" }]),
    ).toThrow();
    expect(() =>
      createPublicRouteRegistry([{ method: "BAD", path: "/api/x", kind: "custom" }]),
    ).toThrow();
    const registry = createPublicRouteRegistry([
      { method: "POST", path: "/api/auth/refresh", kind: "auth" },
      { method: "GET", path: "/api/auth/oauth/:provider/start", kind: "auth" },
    ]);
    expect(registry.match("GET", "/api/recipes/public-recipe")?.params.slug).toBe("public-recipe");
    expect(registry.match("GET", "/api/recipes/public-recipe/")?.rule.kind).not.toBe(
      "public_recipe",
    );
    expect(registry.match("POST", "/api/auth/refresh")).not.toBeNull();
    expect(registry.match("GET", "/api/auth/refresh")).toBeNull();
    expect(registry.match("GET", "/api/auth/oauth/youtube/start")?.params.provider).toBe("youtube");
    expect(registry.match("GET", "/api/auth/oauth/youtube/start/extra")).toBeNull();
    const unused = vi.fn();
    expect(unused).not.toHaveBeenCalled();
  });
});
