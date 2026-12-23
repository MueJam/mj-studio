import { describe, expect, it, vi } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import {
  ACCESS_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from "../../src/auth/cookies";
import { createAesGcmVault } from "../../src/auth/crypto";
import { AUTH_PUBLIC_ROUTES, createAuthHandlers } from "../../src/auth/handlers";
import { OAuthService } from "../../src/auth/oauth";
import { SessionService } from "../../src/auth/session-service";
import { createEgressClient } from "../../src/egress/client";
import { createHostAllowlist } from "../../src/egress/url-policy";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  createTestClock,
  createTestEnv,
  extractSetCookies,
  findSetCookie,
  InMemorySessionRepository,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "./helpers";

async function buildHandlerApp() {
  const clock = createTestClock();
  const config = loadEdgeSecurityConfig(createTestEnv());
  const repository = new InMemorySessionRepository();
  const sessionService = new SessionService({ repository, config, nowFn: clock.now });
  const vault = await createAesGcmVault(config.oauthEncKeyV1);
  const allowedHosts = createHostAllowlist(["accounts.example", "oauth.example"]);
  const fetchFn = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          access_token: "oauth-access",
          refresh_token: "oauth-refresh",
          token_type: "Bearer",
          expires_in: 3600,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  );
  const oauthService = new OAuthService({
    config,
    vault,
    egress: createEgressClient({ allowedHosts, fetchFn: fetchFn as unknown as typeof fetch }),
    allowedHosts,
    providers: [
      {
        id: "youtube",
        authorizationEndpoint: "https://accounts.example/authorize",
        tokenEndpoint: "https://oauth.example/token",
        clientId: "client-id",
        clientSecret: "client-secret",
        scopes: ["openid"],
      },
    ],
    nowFn: clock.now,
  });
  const onOAuthTokens = vi.fn();
  const handlers = createAuthHandlers({
    sessionService,
    oauthService,
    nowFn: clock.now,
    onOAuthTokens,
  });
  const app = createEdgeSecurityApp({
    config,
    nowFn: clock.now,
    extraPublicRoutes: AUTH_PUBLIC_ROUTES,
  });
  app.post("/api/auth/refresh", handlers.refresh);
  app.post("/api/auth/logout", handlers.logout);
  app.get("/api/auth/oauth/:provider/start", handlers.oauthStart);
  app.get("/api/auth/oauth/:provider/callback", handlers.oauthCallback);
  return { app, config, repository, sessionService, onOAuthTokens, clock };
}

describe("refresh and logout handlers", () => {
  it("rotates cookies with secure flags, returns 204 with no token body, and revokes on replay", async () => {
    const { app, sessionService, repository } = await buildHandlerApp();
    const issued = await sessionService.issueSession({ userId: TEST_USER_ID });
    const refreshCookie = `${REFRESH_COOKIE_NAME}=${issued.refreshToken}`;

    const rotated = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/refresh`, {
        method: "POST",
        headers: { cookie: refreshCookie, origin: TEST_APP_ORIGIN },
      }),
    );
    expect(rotated.status).toBe(204);
    expect(await rotated.text()).toBe("");
    expect(rotated.headers.get("cache-control")).toBe("no-store");
    const accessSetCookie = findSetCookie(rotated, ACCESS_COOKIE_NAME);
    const refreshSetCookie = findSetCookie(rotated, REFRESH_COOKIE_NAME);
    expect(accessSetCookie).toContain("HttpOnly");
    expect(accessSetCookie).toContain("Secure");
    expect(accessSetCookie).toContain("SameSite=Lax");
    expect(accessSetCookie).toContain("Max-Age=900");
    expect(accessSetCookie).toContain("Path=/");
    expect(refreshSetCookie).toContain("HttpOnly");
    expect(refreshSetCookie).toContain("Secure");
    expect(refreshSetCookie).toContain("SameSite=Lax");
    expect(refreshSetCookie).toContain("Path=/api/auth");

    const newRefreshValue = (refreshSetCookie?.split(";")[0] ?? "").split("=").slice(1).join("=");
    expect(newRefreshValue).not.toBe(issued.refreshToken);

    const replay = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/refresh`, {
        method: "POST",
        headers: { cookie: refreshCookie, origin: TEST_APP_ORIGIN },
      }),
    );
    expect(replay.status).toBe(401);
    expect(await replay.json()).toMatchObject({ error: { code: "unauthorized" } });
    const cleared = extractSetCookies(replay);
    expect(
      cleared.some(
        (cookie) => cookie.startsWith(`${ACCESS_COOKIE_NAME}=`) && cookie.includes("Max-Age=0"),
      ),
    ).toBe(true);
    expect(
      cleared.some(
        (cookie) => cookie.startsWith(`${REFRESH_COOKIE_NAME}=`) && cookie.includes("Max-Age=0"),
      ),
    ).toBe(true);
    expect((await repository.findById(issued.sessionId))?.revokedAtMs).not.toBeNull();

    const afterRevoke = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/refresh`, {
        method: "POST",
        headers: { cookie: `${REFRESH_COOKIE_NAME}=${newRefreshValue}`, origin: TEST_APP_ORIGIN },
      }),
    );
    expect(afterRevoke.status).toBe(401);
  });

  it("rejects duplicate refresh cookies and clears them, and logout revokes", async () => {
    const { app, sessionService, repository } = await buildHandlerApp();
    const issued = await sessionService.issueSession({ userId: TEST_USER_ID });
    const duplicate = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/refresh`, {
        method: "POST",
        headers: {
          cookie: `${REFRESH_COOKIE_NAME}=${issued.refreshToken}; ${REFRESH_COOKIE_NAME}=other`,
          origin: TEST_APP_ORIGIN,
        },
      }),
    );
    expect(duplicate.status).toBe(401);
    expect(findSetCookie(duplicate, REFRESH_COOKIE_NAME)).toContain("Max-Age=0");

    const logout = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: {
          cookie: `${REFRESH_COOKIE_NAME}=${issued.refreshToken}`,
          origin: TEST_APP_ORIGIN,
        },
      }),
    );
    expect(logout.status).toBe(204);
    expect(findSetCookie(logout, ACCESS_COOKIE_NAME)).toContain("Max-Age=0");
    expect(findSetCookie(logout, REFRESH_COOKIE_NAME)).toContain("Max-Age=0");
    expect((await repository.findById(issued.sessionId))?.revokedAtMs).not.toBeNull();
  });
});

describe("OAuth start and callback handlers", () => {
  it("starts with encrypted state cookie and completes with pinned redirect and encrypted tokens", async () => {
    const { app, onOAuthTokens } = await buildHandlerApp();
    const start = await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/auth/oauth/youtube/start`));
    expect(start.status).toBe(302);
    expect(start.headers.get("cache-control")).toBe("no-store");
    const location = start.headers.get("location") ?? "";
    const authorizeUrl = new URL(location);
    expect(authorizeUrl.origin).toBe("https://accounts.example");
    const state = authorizeUrl.searchParams.get("state") ?? "";
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stateCookie = findSetCookie(start, OAUTH_STATE_COOKIE_NAME);
    expect(stateCookie).toContain("HttpOnly");
    expect(stateCookie).toContain("Secure");
    expect(stateCookie).toContain("SameSite=Lax");
    expect(stateCookie).toContain("Path=/api/auth/oauth");
    const stateCookiePair = stateCookie?.split(";")[0] ?? "";

    const callback = await app.fetch(
      new Request(
        `${TEST_APP_ORIGIN}/api/auth/oauth/youtube/callback?code=abc123&state=${encodeURIComponent(state)}`,
        {
          headers: {
            cookie: stateCookiePair,
            "sec-fetch-site": "cross-site",
            "x-forwarded-host": "evil.example",
          },
        },
      ),
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe(`${TEST_APP_ORIGIN}/studio`);
    expect(callback.headers.get("cache-control")).toBe("no-store");
    expect(findSetCookie(callback, OAUTH_STATE_COOKIE_NAME)).toContain("Max-Age=0");
    expect(onOAuthTokens).toHaveBeenCalledTimes(1);
    const passed = onOAuthTokens.mock.calls[0]?.[0] as {
      tokens: { accessTokenEncrypted: string };
    };
    expect(passed.tokens.accessTokenEncrypted).toMatch(/^v1:/);
    expect(JSON.stringify(passed)).not.toContain("oauth-access");
  });

  it("pins OAuth redirects to server APP_ORIGIN despite spoofed forwarded headers and returnPath", async () => {
    const { app, config } = await buildHandlerApp();
    const start = await app.fetch(
      new Request(
        `${TEST_APP_ORIGIN}/api/auth/oauth/youtube/start?returnPath=${encodeURIComponent("//evil.example/steal")}`,
        {
          headers: {
            host: "evil.example",
            "x-forwarded-host": "evil.example",
            "x-forwarded-proto": "http",
          },
        },
      ),
    );
    expect(start.status).toBe(302);
    const authorizeUrl = new URL(start.headers.get("location") ?? "");
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(
      `${config.appOrigin}/api/auth/oauth/youtube/callback`,
    );
    const state = authorizeUrl.searchParams.get("state") ?? "";
    const stateCookiePair = findSetCookie(start, OAUTH_STATE_COOKIE_NAME)?.split(";")[0] ?? "";

    const callback = await app.fetch(
      new Request(
        `${TEST_APP_ORIGIN}/api/auth/oauth/youtube/callback?code=abc&state=${encodeURIComponent(state)}`,
        {
          headers: {
            cookie: stateCookiePair,
            host: "evil.example",
            "x-forwarded-host": "evil.example",
          },
        },
      ),
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe(`${config.appOrigin}/studio`);
  });

  it("clears the state cookie on callback failures so it cannot be replayed", async () => {
    const { app } = await buildHandlerApp();
    const failingCallbacks: Array<[string, number]> = [
      [`${TEST_APP_ORIGIN}/api/auth/oauth/youtube/callback?code=abc&state=wrong`, 400],
      [`${TEST_APP_ORIGIN}/api/auth/oauth/youtube/callback?code=abc`, 400],
      [`${TEST_APP_ORIGIN}/api/auth/oauth/unknown/callback?code=abc&state=wrong`, 404],
    ];
    for (const [url, expectedStatus] of failingCallbacks) {
      const response = await app.fetch(
        new Request(url, {
          headers: { cookie: `${OAUTH_STATE_COOKIE_NAME}=v1:invalid` },
        }),
      );
      expect(response.status, url).toBe(expectedStatus);
      const clearCookie = findSetCookie(response, OAUTH_STATE_COOKIE_NAME);
      expect(clearCookie, url).toContain("Max-Age=0");
    }
  });
});
