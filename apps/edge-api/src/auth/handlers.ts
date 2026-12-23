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
  { method: "GET", path: "/api/auth/oauth/:provider/start", kind: "auth" },
  { method: "GET", path: "/api/auth/oauth/:provider/callback", kind: "auth" },
] as const;

export interface OAuthTokensContext {
  readonly providerId: string;
  readonly tokens: OAuthTokens;
  readonly createdAtMs: number;
}

export interface AuthHandlersOptions {
  readonly sessionService: SessionService;
  readonly oauthService?: OAuthService;
  readonly nowFn?: () => number;
  readonly onOAuthTokens?: (context: OAuthTokensContext) => void | Promise<void>;
}

export interface AuthHandlers {
  refresh(c: Context<EdgeEnv>): Promise<Response>;
  logout(c: Context<EdgeEnv>): Promise<Response>;
  oauthStart(c: Context<EdgeEnv>): Promise<Response>;
  oauthCallback(c: Context<EdgeEnv>): Promise<Response>;
}

export function createAuthHandlers(options: AuthHandlersOptions): AuthHandlers {
  const nowFn = options.nowFn ?? Date.now;
  return {
    refresh: (c) => handleRefresh(c, options.sessionService, nowFn),
    logout: (c) => handleLogout(c, options.sessionService),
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
