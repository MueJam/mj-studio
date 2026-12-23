import { describe, expect, it, vi } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from "../../src/auth/cookies";
import {
  AUTH_PUBLIC_ROUTES,
  type CredentialAuthService,
  createAuthHandlers,
} from "../../src/auth/handlers";
import { SessionService } from "../../src/auth/session-service";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  createTestClock,
  createTestEnv,
  findSetCookie,
  InMemorySessionRepository,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "./helpers";

function buildCredentialApp(credentials?: CredentialAuthService) {
  const clock = createTestClock();
  const config = loadEdgeSecurityConfig(createTestEnv());
  const repository = new InMemorySessionRepository();
  const sessionService = new SessionService({ repository, config, nowFn: clock.now });
  const handlers = createAuthHandlers({
    sessionService,
    ...(credentials !== undefined ? { credentials } : {}),
    nowFn: clock.now,
  });
  const app = createEdgeSecurityApp({
    config,
    nowFn: clock.now,
    extraPublicRoutes: AUTH_PUBLIC_ROUTES,
  });
  app.post("/api/auth/sign-in", handlers.signIn);
  app.post("/api/auth/sign-up", handlers.signUp);
  app.post("/api/auth/forgot-password", handlers.forgotPassword);
  return { app, repository };
}

function postJson(path: string, body: unknown): Request {
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: TEST_APP_ORIGIN },
    body: JSON.stringify(body),
  });
}

describe("credential auth handlers", () => {
  it("issues secure httpOnly session cookies on sign-in without returning tokens", async () => {
    const service: CredentialAuthService = {
      authenticate: vi.fn(async () => ({ ok: true, userId: TEST_USER_ID }) as const),
      register: vi.fn(async () => ({ ok: false, code: "invalid_input", message: "n/a" }) as const),
      requestPasswordReset: vi.fn(async () => undefined),
    };
    const { app } = buildCredentialApp(service);
    const response = await app.fetch(
      postJson("/api/auth/sign-in", { email: "Creator@Example.com", password: "secret-pass" }),
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(service.authenticate).toHaveBeenCalledWith("creator@example.com", "secret-pass");
    const accessCookie = findSetCookie(response, ACCESS_COOKIE_NAME) ?? "";
    const refreshCookie = findSetCookie(response, REFRESH_COOKIE_NAME) ?? "";
    expect(accessCookie).toContain("HttpOnly");
    expect(accessCookie).toContain("Secure");
    expect(refreshCookie).toContain("HttpOnly");
    expect(refreshCookie).toContain("Secure");
    expect(refreshCookie).toContain("Path=/api/auth");
    const refreshValue = (refreshCookie.split(";")[0] ?? "").split("=")[1] ?? "";
    expect(refreshValue.length).toBeGreaterThan(20);
  });

  it("maps invalid credentials, duplicate email and weak password to safe JSON errors", async () => {
    const service: CredentialAuthService = {
      authenticate: vi.fn(
        async () =>
          ({
            ok: false,
            code: "invalid_credentials",
            message: "Email or password is incorrect.",
          }) as const,
      ),
      register: vi.fn(async (_email, password) =>
        password.length < 8
          ? ({ ok: false, code: "weak_password", message: "Use at least 8 characters." } as const)
          : ({
              ok: false,
              code: "email_taken",
              message: "That email already has an account.",
            } as const),
      ),
      requestPasswordReset: vi.fn(async () => undefined),
    };
    const { app } = buildCredentialApp(service);
    const badSignIn = await app.fetch(
      postJson("/api/auth/sign-in", { email: "a@b.co", password: "wrong" }),
    );
    expect(badSignIn.status).toBe(401);
    expect(await badSignIn.json()).toMatchObject({
      error: { code: "invalid_credentials" },
    });

    const weak = await app.fetch(
      postJson("/api/auth/sign-up", { email: "a@b.co", password: "short" }),
    );
    expect(weak.status).toBe(400);
    const taken = await app.fetch(
      postJson("/api/auth/sign-up", { email: "a@b.co", password: "long-enough" }),
    );
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ error: { code: "email_taken" } });

    const invalid = await app.fetch(postJson("/api/auth/sign-in", { email: "", password: "" }));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "invalid_input" } });
  });

  it("accepts reset requests without account enumeration and reports when credentials are not configured", async () => {
    const service: CredentialAuthService = {
      authenticate: vi.fn(async () => ({ ok: true as const, userId: TEST_USER_ID })),
      register: vi.fn(async () => ({ ok: true as const, userId: TEST_USER_ID })),
      requestPasswordReset: vi.fn(async () => undefined),
    };
    const configured = buildCredentialApp(service);
    const reset = await configured.app.fetch(
      postJson("/api/auth/forgot-password", { email: "a@b.co" }),
    );
    expect(reset.status).toBe(202);
    expect(reset.headers.get("cache-control")).toBe("no-store");
    expect(service.requestPasswordReset).toHaveBeenCalledWith("a@b.co");

    const unconfigured = buildCredentialApp();
    const missing = await unconfigured.app.fetch(
      postJson("/api/auth/sign-in", { email: "a@b.co", password: "password" }),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "auth_not_configured" } });
  });
});
