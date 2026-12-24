import { type Context, Hono } from "hono";
import { z } from "zod";
import type { BetterAuthBridge } from "../auth/better-auth";
import { clearAuthCookies, readCookieStrict } from "../auth/cookies";
import { utf8Decode } from "../auth/crypto";
import { type AuthHandlers, type AuthHandlersOptions, createAuthHandlers } from "../auth/handlers";
import { jsonError } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import type { EdgeEnv } from "../middleware/types";
import { type AuthExtrasDeps, registerAuthExtrasRoutes } from "./auth-extras";

export const AUTH_COMPAT_PUBLIC_ROUTES = [
  { method: "POST", path: "/api/send-otp", kind: "auth" },
  { method: "POST", path: "/api/verify-otp", kind: "auth" },
  { method: "POST", path: "/api/reset-password", kind: "auth" },
  { method: "POST", path: "/api/auth/token", kind: "auth" },
  { method: "POST", path: "/api/register", kind: "auth" },
  { method: "POST", path: "/api/auth/logout", kind: "auth" },
] as const;

const tokenSignInSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(512),
  })
  .strict();

const registerSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(512),
    name: z.string().trim().min(1).max(120).optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export interface AuthCompatDeps {
  readonly authExtras?: AuthExtrasDeps;
  readonly auth?: AuthHandlersOptions;
  readonly betterAuth?: BetterAuthBridge;
  readonly appOrigin?: string;
}

const BETTER_AUTH_COOKIE_NAMES = ["muejam.session_token", "__Secure-muejam.session_token"] as const;

function hasBetterAuthCookie(cookieHeader: string | undefined): boolean {
  if (cookieHeader === undefined) return false;
  return BETTER_AUTH_COOKIE_NAMES.some(
    (name) => readCookieStrict(cookieHeader, name).status !== "missing",
  );
}

function extractOriginFromReferer(referer: string): string | null {
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

/**
 * Enforces same-origin `Origin` / `Referer` validation against `appOrigin` for
 * mutating endpoints when a Better Auth session cookie or cross-origin metadata is present.
 */
export function checkBetterAuthCsrf(
  c: Context<EdgeEnv>,
  appOrigin: string | undefined,
): Response | null {
  if (appOrigin === undefined) return null;
  const origin = c.req.header("origin");
  if (origin !== undefined) {
    return origin === appOrigin
      ? null
      : jsonError(403, "csrf_origin_mismatch", "Cross-origin request rejected.");
  }
  const referer = c.req.header("referer");
  if (referer !== undefined) {
    return extractOriginFromReferer(referer) === appOrigin
      ? null
      : jsonError(403, "csrf_origin_mismatch", "Cross-origin request rejected.");
  }
  if (!hasBetterAuthCookie(c.req.header("cookie"))) return null;
  const fetchSite = (c.req.header("sec-fetch-site") ?? "").trim().toLowerCase();
  if (fetchSite === "same-origin") return null;
  return jsonError(403, "csrf_origin_mismatch", "Same-origin request metadata required.");
}

interface SafeUserDto {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

function parseJsonBody<T>(c: Context<EdgeEnv>, schema: z.ZodType<T>): T | Response {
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
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Request body is invalid.");
}

function createExtrasDelegator(
  extras: AuthExtrasDeps,
): (targetPath: string) => (c: Context<EdgeEnv>) => Promise<Response> {
  const sub = new Hono<EdgeEnv>();
  sub.use("*", async (c, next) => {
    const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
    c.set("validatedJsonBytes", bytes);
    await next();
  });
  registerAuthExtrasRoutes(sub, extras);
  return (targetPath: string) =>
    async (c: Context<EdgeEnv>): Promise<Response> => {
      const bodyBytes = getValidatedBodyBytes(c);
      const url = new URL(c.req.url);
      url.pathname = targetPath;
      const forwarded = new Request(url.toString(), {
        method: c.req.method,
        headers: new Headers(c.req.raw.headers),
        body: bodyBytes.byteLength > 0 ? (bodyBytes as unknown as BodyInit) : null,
      });
      return sub.fetch(forwarded);
    };
}

function collectSetCookieHeaders(response: Response): string[] {
  const headers = response.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const single = response.headers.get("set-cookie");
  return single === null ? [] : [single];
}

function buildForwardHeaders(c: Context<EdgeEnv>): Headers {
  const headers = new Headers({ "content-type": "application/json" });
  const origin = c.req.header("origin");
  if (origin !== undefined) headers.set("origin", origin);
  const referer = c.req.header("referer");
  if (referer !== undefined) headers.set("referer", referer);
  const fetchSite = c.req.header("sec-fetch-site");
  if (fetchSite !== undefined) headers.set("sec-fetch-site", fetchSite);
  const cookie = c.req.header("cookie");
  if (cookie !== undefined) headers.set("cookie", cookie);
  return headers;
}

function extractSafeUser(payload: unknown): SafeUserDto | null {
  if (payload === null || typeof payload !== "object") return null;
  const user = (payload as Record<string, unknown>).user;
  if (user === null || typeof user !== "object") return null;
  const u = user as Record<string, unknown>;
  if (typeof u.id !== "string" || typeof u.email !== "string") return null;
  return {
    id: u.id,
    email: u.email,
    name: typeof u.name === "string" ? u.name : "",
  };
}

function sanitizeBetterAuthResponse(
  upstream: Response,
  rawJson: unknown,
  successFlag: "authenticated" | "registered",
): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  for (const cookie of collectSetCookieHeaders(upstream)) {
    headers.append("set-cookie", cookie);
  }
  if (upstream.ok) {
    const user = extractSafeUser(rawJson);
    const body = user !== null ? { [successFlag]: true, user } : { [successFlag]: true };
    return new Response(JSON.stringify(body), { status: upstream.status, headers });
  }
  const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 401;
  const message =
    status === 409 ? "Account already exists." : "Authentication request was rejected.";
  return new Response(JSON.stringify({ error: { code: "auth_failed", message } }), {
    status,
    headers,
  });
}

async function forwardBetterAuthJson(
  c: Context<EdgeEnv>,
  betterAuth: BetterAuthBridge,
  targetPath: string,
  payload: Record<string, unknown>,
  successFlag: "authenticated" | "registered",
): Promise<Response> {
  const url = new URL(c.req.url);
  url.pathname = targetPath;
  const upstream = await betterAuth.handler(
    new Request(url.toString(), {
      method: "POST",
      headers: buildForwardHeaders(c),
      body: JSON.stringify(payload),
    }),
  );
  let parsed: unknown = null;
  try {
    parsed = await upstream.json();
  } catch {
    parsed = null;
  }
  return sanitizeBetterAuthResponse(upstream, parsed, successFlag);
}

async function handleTokenSignIn(
  c: Context<EdgeEnv>,
  deps: AuthCompatDeps,
  legacyHandlers: AuthHandlers | null,
): Promise<Response> {
  const body = parseJsonBody(c, tokenSignInSchema);
  if (body instanceof Response) return body;
  if (deps.betterAuth !== undefined) {
    return forwardBetterAuthJson(
      c,
      deps.betterAuth,
      "/api/auth/sign-in/email",
      { email: body.email.toLowerCase(), password: body.password },
      "authenticated",
    );
  }
  if (legacyHandlers !== null) return legacyHandlers.signIn(c);
  return jsonError(404, "auth_not_configured", "Credential auth is not configured.");
}

async function handleRegister(
  c: Context<EdgeEnv>,
  deps: AuthCompatDeps,
  legacyHandlers: AuthHandlers | null,
): Promise<Response> {
  const body = parseJsonBody(c, registerSchema);
  if (body instanceof Response) return body;
  if (deps.betterAuth !== undefined) {
    const fallbackName = body.email.split("@")[0] || "Creator";
    return forwardBetterAuthJson(
      c,
      deps.betterAuth,
      "/api/auth/sign-up/email",
      {
        email: body.email.toLowerCase(),
        password: body.password,
        name: body.name ?? body.displayName ?? fallbackName,
      },
      "registered",
    );
  }
  if (legacyHandlers !== null) return legacyHandlers.signUp(c);
  return jsonError(404, "auth_not_configured", "Credential auth is not configured.");
}

async function handleBetterAuthLogout(
  c: Context<EdgeEnv>,
  betterAuth: BetterAuthBridge,
): Promise<Response> {
  const url = new URL(c.req.url);
  url.pathname = "/api/auth/sign-out";
  const upstream = await betterAuth.handler(
    new Request(url.toString(), {
      method: "POST",
      headers: buildForwardHeaders(c),
      body: "{}",
    }),
  );
  if (!upstream.ok) {
    const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 403;
    return jsonError(status, "logout_rejected", "Logout request was rejected.");
  }
  for (const cookie of collectSetCookieHeaders(upstream)) {
    c.header("Set-Cookie", cookie, { append: true });
  }
  clearAuthCookies(c);
  c.header("Cache-Control", "no-store");
  return c.body(null, 204);
}

async function handleCompatLogout(
  c: Context<EdgeEnv>,
  deps: AuthCompatDeps,
  legacyHandlers: AuthHandlers | null,
): Promise<Response> {
  const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
  if (csrfRejection !== null) return csrfRejection;
  if (deps.betterAuth !== undefined) return handleBetterAuthLogout(c, deps.betterAuth);
  if (legacyHandlers !== null) return legacyHandlers.logout(c);
  clearAuthCookies(c);
  c.header("Cache-Control", "no-store");
  return c.body(null, 204);
}

/** Registers Studio top-level OTP, password-reset, sign-in, register, and logout compat routes. */
export function registerAuthCompatRoutes(app: Hono<EdgeEnv>, deps: AuthCompatDeps): void {
  const legacyHandlers = deps.auth !== undefined ? createAuthHandlers(deps.auth) : null;
  if (deps.authExtras !== undefined) {
    const delegate = createExtrasDelegator(deps.authExtras);
    app.post("/api/send-otp", delegate("/api/auth/send-otp"));
    app.post("/api/verify-otp", delegate("/api/auth/verify-otp"));
    app.post("/api/reset-password", delegate("/api/auth/reset-password"));
  }
  app.post("/api/auth/token", (c) => handleTokenSignIn(c, deps, legacyHandlers));
  app.post("/api/register", (c) => handleRegister(c, deps, legacyHandlers));
  app.post("/api/auth/logout", (c) => handleCompatLogout(c, deps, legacyHandlers));
}
