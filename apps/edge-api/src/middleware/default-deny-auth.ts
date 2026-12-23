import type { Context, MiddlewareHandler, Next } from "hono";
import { verifyAccessToken } from "../auth/access-token";
import type { EdgeSecurityConfig } from "../auth/config";
import { ACCESS_COOKIE_NAME, readCookieStrict } from "../auth/cookies";
import { jsonError } from "./http-errors";
import {
  createPublicRouteRegistry,
  PUBLIC_RECIPE_RATE_LIMIT,
  type PublicRouteMatch,
  type PublicRouteRule,
} from "./public-routes";
import { createFixedWindowRateLimiter, type IRateLimiter } from "./rate-limit";
import { type EdgeEnv, getCanonicalPath, isApiPath } from "./types";

export interface DefaultDenyAuthOptions {
  readonly config: EdgeSecurityConfig;
  readonly publicRoutes?: readonly PublicRouteRule[];
  readonly rateLimiter?: IRateLimiter;
  readonly nowFn?: () => number;
  readonly publicRecipeRateLimit?: {
    readonly limit?: number;
    readonly windowMs?: number;
  };
}

const MAX_CLIENT_KEY_LENGTH = 64;
const CLIENT_KEY_PATTERN = /^[A-Za-z0-9:._-]+$/;

export function createDefaultDenyAuth(options: DefaultDenyAuthOptions): MiddlewareHandler<EdgeEnv> {
  const registry = createPublicRouteRegistry(options.publicRoutes);
  const nowFn = options.nowFn ?? Date.now;
  const rateLimiter =
    options.rateLimiter ??
    createFixedWindowRateLimiter({
      limit: options.publicRecipeRateLimit?.limit ?? PUBLIC_RECIPE_RATE_LIMIT.limit,
      windowMs: options.publicRecipeRateLimit?.windowMs ?? PUBLIC_RECIPE_RATE_LIMIT.windowMs,
      nowFn,
    });
  return async (c, next) => {
    const pathname = getCanonicalPath(c);
    if (pathname === null) return jsonError(400, "invalid_path", "Request path is invalid.");
    if (!isApiPath(pathname)) {
      await next();
      return undefined;
    }
    return handleApiRequest(c, next, {
      pathname,
      registry,
      rateLimiter,
      config: options.config,
      nowMs: nowFn(),
    });
  };
}

async function handleApiRequest(
  c: Context<EdgeEnv>,
  next: Next,
  params: {
    readonly pathname: string;
    readonly registry: ReturnType<typeof createPublicRouteRegistry>;
    readonly rateLimiter: IRateLimiter;
    readonly config: EdgeSecurityConfig;
    readonly nowMs: number;
  },
): Promise<Response | undefined> {
  const match = params.registry.match(c.req.method, params.pathname);
  if (match !== null) {
    if (match.rule.kind === "public_recipe") {
      return handlePublicRecipe(c, next, match, params.rateLimiter);
    }
    await next();
    return undefined;
  }
  const rejection = await authenticateAccessCookie(c, params.config, params.nowMs);
  if (rejection !== null) return rejection;
  await next();
  return undefined;
}

async function authenticateAccessCookie(
  c: Context<EdgeEnv>,
  config: EdgeSecurityConfig,
  nowMs: number,
): Promise<Response | null> {
  const cookie = readCookieStrict(c.req.header("cookie"), ACCESS_COOKIE_NAME);
  if (cookie.status !== "ok") return jsonError(401, "unauthorized", "Authentication required.");
  const claims = await verifyAccessToken(cookie.value, config.sessionSigningKey, nowMs);
  if (claims === null) return jsonError(401, "unauthorized", "Authentication required.");
  c.set("auth", claims);
  c.set("ownerId", claims.sub);
  return null;
}

async function handlePublicRecipe(
  c: Context<EdgeEnv>,
  next: Next,
  match: PublicRouteMatch,
  rateLimiter: IRateLimiter,
): Promise<Response | undefined> {
  const slug = match.params.slug ?? "";
  const clientKey = readClientKey(c);
  const decision = await rateLimiter.consume(`recipe:${clientKey}:${slug}`);
  if (!decision.allowed) {
    return jsonError(429, "rate_limited", "Too many requests.", {
      "Retry-After": String(decision.retryAfterSec),
    });
  }
  c.set("publicRecipeSlug", slug);
  await next();
  return undefined;
}

function readClientKey(c: Context<EdgeEnv>): string {
  const raw = c.req.header("cf-connecting-ip")?.trim() ?? "";
  if (raw.length === 0 || raw.length > MAX_CLIENT_KEY_LENGTH || !CLIENT_KEY_PATTERN.test(raw)) {
    return "unknown";
  }
  return raw;
}
