import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { jsonError } from "../middleware/http-errors";
import type { EdgeEnv } from "../middleware/types";
import {
  appendSetCookie,
  buildAccessCookie,
  buildOAuthStateCookie,
  buildRefreshCookie,
  clearAuthCookies,
  clearOAuthStateCookie,
  OAUTH_STATE_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  readCookieStrict,
} from "./cookies";
import { OAuthError, type OAuthService, type OAuthTokens } from "./oauth";
import type { SessionService } from "./session-service";

export const AUTH_PUBLIC_ROUTES = [
  { method: "POST", path: "/api/auth/refresh", kind: "auth" },
  { method: "POST", path: "/api/auth/logout", kind: "auth" },
  { method: "POST", path: "/api/auth/sign-in", kind: "auth" },
  { method: "POST", path: "/api/auth/sign-up", kind: "auth" },
  { method: "POST", path: "/api/auth/forgot-password", kind: "auth" },
  { method: "GET", path: "/api/auth/oauth/:provider/start", kind: "auth" },
  { method: "GET", path: "/api/auth/oauth/:provider/callback", kind: "auth" },
] as const;

export type CredentialAuthFailureCode =
  | "invalid_credentials"
  | "email_taken"
  | "weak_password"
  | "invalid_input";

export type CredentialAuthResult =
  | { readonly ok: true; readonly userId: string }
  | { readonly ok: false; readonly code: CredentialAuthFailureCode; readonly message: string };

export interface CredentialAuthService {
  authenticate(email: string, password: string): Promise<CredentialAuthResult>;
  register(email: string, password: string): Promise<CredentialAuthResult>;
  requestPasswordReset(email: string): Promise<void>;
}

interface CredentialBody {
  readonly email: string;
  readonly password: string;
}

export interface OAuthTokensContext {
  readonly providerId: string;
  readonly tokens: OAuthTokens;
  readonly createdAtMs: number;
}

export interface AuthHandlersOptions {
  readonly sessionService: SessionService;
  readonly oauthService?: OAuthService;
  readonly credentials?: CredentialAuthService;
  readonly nowFn?: () => number;
  readonly onOAuthTokens?: (context: OAuthTokensContext) => void | Promise<void>;
}

export interface AuthHandlers {
  refresh(c: Context<EdgeEnv>): Promise<Response>;
  logout(c: Context<EdgeEnv>): Promise<Response>;
  signIn(c: Context<EdgeEnv>): Promise<Response>;
  signUp(c: Context<EdgeEnv>): Promise<Response>;
  forgotPassword(c: Context<EdgeEnv>): Promise<Response>;
  oauthStart(c: Context<EdgeEnv>): Promise<Response>;
  oauthCallback(c: Context<EdgeEnv>): Promise<Response>;
}

export function createAuthHandlers(options: AuthHandlersOptions): AuthHandlers {
  const nowFn = options.nowFn ?? Date.now;
  return {
    refresh: (c) => handleRefresh(c, options.sessionService, nowFn),
    logout: (c) => handleLogout(c, options.sessionService),
    signIn: (c) => handleCredentialAuth(c, options, nowFn, "sign-in"),
    signUp: (c) => handleCredentialAuth(c, options, nowFn, "sign-up"),
    forgotPassword: (c) => handleForgotPassword(c, options),
    oauthStart: (c) => handleOAuthStart(c, options.oauthService),
    oauthCallback: (c) => handleOAuthCallback(c, options),
  };
}

async function handleRefresh(
  c: Context<EdgeEnv>,
  sessionService: SessionService,
  nowFn: () => number,
): Promise<Response> {
  const cookie = readCookieStrict(c.req.header("cookie"), REFRESH_COOKIE_NAME);
  if (cookie.status !== "ok") {
    clearAuthCookies(c);
    return handlerJsonError(c, 401, "unauthorized", "Invalid session.");
  }
  const rotated = await sessionService.rotateRefreshToken(cookie.value);
  if (!rotated.ok) {
    clearAuthCookies(c);
    return handlerJsonError(c, 401, "unauthorized", "Invalid session.");
  }
  const nowMs = nowFn();
  const tokens = rotated.tokens;
  const accessMaxAgeSec = Math.max(0, Math.floor((tokens.accessExpiresAtMs - nowMs) / 1_000));
  appendSetCookie(c, buildAccessCookie(tokens.accessToken, accessMaxAgeSec, nowMs));
  appendSetCookie(c, buildRefreshCookie(tokens.refreshToken, tokens.refreshExpiresAtMs, nowMs));
  c.header("Cache-Control", "no-store");
  return c.body(null, 204);
}

async function handleLogout(
  c: Context<EdgeEnv>,
  sessionService: SessionService,
): Promise<Response> {
  const cookie = readCookieStrict(c.req.header("cookie"), REFRESH_COOKIE_NAME);
  if (cookie.status === "ok") {
    await sessionService.revokeByRefreshToken(cookie.value);
  }
  clearAuthCookies(c);
  c.header("Cache-Control", "no-store");
  return c.body(null, 204);
}

async function handleOAuthStart(
  c: Context<EdgeEnv>,
  oauthService: OAuthService | undefined,
): Promise<Response> {
  if (oauthService === undefined) {
    return jsonError(404, "unknown_provider", "OAuth is not configured.");
  }
  const providerId = c.req.param("provider") ?? "";
  const returnPath = c.req.query("returnPath");
  try {
    const started = await oauthService.start(providerId, {
      ...(returnPath !== undefined ? { returnPath } : {}),
    });
    appendSetCookie(c, buildOAuthStateCookie(started.stateCookieValue, started.stateMaxAgeSec));
    c.header("Cache-Control", "no-store");
    c.header("Location", started.authorizationUrl);
    return c.body(null, 302);
  } catch (error) {
    if (error instanceof OAuthError && error.code === "unknown_provider") {
      return jsonError(404, "unknown_provider", "OAuth provider is not configured.");
    }
    return jsonError(400, "oauth_unavailable", "OAuth provider is unavailable.");
  }
}

async function handleOAuthCallback(
  c: Context<EdgeEnv>,
  options: AuthHandlersOptions,
): Promise<Response> {
  clearOAuthStateCookie(c);
  c.header("Cache-Control", "no-store");
  const oauthService = options.oauthService;
  if (oauthService === undefined) {
    return jsonError(404, "unknown_provider", "OAuth is not configured.");
  }
  const providerId = c.req.param("provider") ?? "";
  const cookie = readCookieStrict(c.req.header("cookie"), OAUTH_STATE_COOKIE_NAME);
  try {
    const completed = await oauthService.completeCallback({
      providerId,
      stateCookieValue: cookie.status === "ok" ? cookie.value : null,
      stateParam: c.req.query("state") ?? null,
      code: c.req.query("code") ?? null,
    });
    await options.onOAuthTokens?.({
      providerId: completed.providerId,
      tokens: completed.tokens,
      createdAtMs: (options.nowFn ?? Date.now)(),
    });
    c.header("Location", completed.redirectTo);
    return c.body(null, 302);
  } catch (error) {
    if (error instanceof OAuthError && error.code === "unknown_provider") {
      return handlerJsonError(c, 404, "unknown_provider", "OAuth provider is not configured.");
    }
    return handlerJsonError(c, 400, "oauth_failed", "OAuth callback failed.");
  }
}

function handlerJsonError(
  c: Context<EdgeEnv>,
  status: ContentfulStatusCode,
  code: string,
  message: string,
): Response {
  c.header("Content-Type", "application/json; charset=utf-8");
  c.header("Cache-Control", "no-store");
  return c.body(JSON.stringify({ error: { code, message } }), status);
}

function setSessionCookies(
  c: Context<EdgeEnv>,
  tokens: Awaited<ReturnType<SessionService["issueSession"]>>,
  nowMs: number,
): void {
  const accessMaxAgeSec = Math.max(0, Math.floor((tokens.accessExpiresAtMs - nowMs) / 1_000));
  appendSetCookie(c, buildAccessCookie(tokens.accessToken, accessMaxAgeSec, nowMs));
  appendSetCookie(c, buildRefreshCookie(tokens.refreshToken, tokens.refreshExpiresAtMs, nowMs));
  c.header("Cache-Control", "no-store");
}

async function readCredentialBody(c: Context<EdgeEnv>): Promise<CredentialBody | null> {
  let payload: unknown;
  try {
    payload = await c.req.json();
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null) return null;
  const email = (payload as Record<string, unknown>).email;
  const password = (payload as Record<string, unknown>).password;
  if (typeof email !== "string" || typeof password !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  if (
    trimmed.length === 0 ||
    trimmed.length > 254 ||
    password.length === 0 ||
    password.length > 512
  ) {
    return null;
  }
  return { email: trimmed, password };
}

async function handleCredentialAuth(
  c: Context<EdgeEnv>,
  options: AuthHandlersOptions,
  nowFn: () => number,
  mode: "sign-in" | "sign-up",
): Promise<Response> {
  if (options.credentials === undefined) {
    return jsonError(404, "auth_not_configured", "Credential auth is not configured.");
  }
  const body = await readCredentialBody(c);
  if (body === null) return jsonError(400, "invalid_input", "Enter a valid email and password.");
  const result =
    mode === "sign-in"
      ? await options.credentials.authenticate(body.email, body.password)
      : await options.credentials.register(body.email, body.password);
  if (!result.ok) {
    const status =
      result.code === "email_taken"
        ? 409
        : result.code === "invalid_input" || result.code === "weak_password"
          ? 400
          : 401;
    return jsonError(status, result.code, result.message);
  }
  const nowMs = nowFn();
  const tokens = await options.sessionService.issueSession({ userId: result.userId });
  setSessionCookies(c, tokens, nowMs);
  return c.body(null, 204);
}

async function readResetEmail(c: Context<EdgeEnv>): Promise<string | null> {
  let payload: unknown;
  try {
    payload = await c.req.json();
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null) return null;
  const email = (payload as Record<string, unknown>).email;
  if (typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 && trimmed.length <= 254 ? trimmed : null;
}

async function handleForgotPassword(
  c: Context<EdgeEnv>,
  options: AuthHandlersOptions,
): Promise<Response> {
  if (options.credentials === undefined) {
    return jsonError(404, "auth_not_configured", "Credential auth is not configured.");
  }
  const email = await readResetEmail(c);
  if (email !== null) {
    try {
      await options.credentials.requestPasswordReset(email);
    } catch {
      /* Reset requests always return the same accepted response to avoid account enumeration. */
    }
  }
  c.header("Cache-Control", "no-store");
  return c.body(null, 202);
}
