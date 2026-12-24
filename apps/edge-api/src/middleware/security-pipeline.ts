import { Hono, type MiddlewareHandler } from "hono";
import type { EdgeSecurityConfig } from "../auth/config";
import { createCsrfOriginGuard } from "./csrf";
import { createDefaultDenyAuth } from "./default-deny-auth";
import { createHtmlSecurityHeaders } from "./html-security-headers";
import { toHttpErrorResponse } from "./http-errors";
import { createRequestBodyLimit } from "./json-body-limit";
import { createOwnerOverrideGuard } from "./ownership";
import type { PublicRouteRule } from "./public-routes";
import type { IRateLimiter } from "./rate-limit";
import type { EdgeEnv } from "./types";

export interface EdgeSecurityDeps {
  readonly config: EdgeSecurityConfig;
  readonly extraPublicRoutes?: readonly PublicRouteRule[];
  readonly publicPrefixes?: readonly string[];
  readonly verifySession?: (headers: Headers) => Promise<{ sub: string; sid: string } | null>;
  readonly rateLimiter?: IRateLimiter;
  readonly nowFn?: () => number;
  readonly nonceGenerator?: () => string;
  readonly publicRecipeRateLimit?: {
    readonly limit?: number;
    readonly windowMs?: number;
  };
}

export function applyEdgeSecurity(app: Hono<EdgeEnv>, deps: EdgeSecurityDeps): void {
  const middlewares = buildSecurityMiddleware(deps);
  for (const middleware of middlewares) {
    app.use("*", middleware);
  }
}

export function createEdgeSecurityApp(deps: EdgeSecurityDeps): Hono<EdgeEnv> {
  const app = new Hono<EdgeEnv>();
  app.onError((error) => toHttpErrorResponse(error));
  applyEdgeSecurity(app, deps);
  return app;
}

function buildSecurityMiddleware(deps: EdgeSecurityDeps): readonly MiddlewareHandler<EdgeEnv>[] {
  return [
    createHtmlSecurityHeaders({
      ...(deps.nonceGenerator !== undefined ? { generateNonce: deps.nonceGenerator } : {}),
    }),
    createCsrfOriginGuard({ appOrigin: deps.config.appOrigin }),
    createRequestBodyLimit(),
    createDefaultDenyAuth({
      config: deps.config,
      ...(deps.extraPublicRoutes !== undefined ? { publicRoutes: deps.extraPublicRoutes } : {}),
      ...(deps.publicPrefixes !== undefined ? { publicPrefixes: deps.publicPrefixes } : {}),
      ...(deps.verifySession !== undefined ? { verifySession: deps.verifySession } : {}),
      ...(deps.rateLimiter !== undefined ? { rateLimiter: deps.rateLimiter } : {}),
      ...(deps.nowFn !== undefined ? { nowFn: deps.nowFn } : {}),
      ...(deps.publicRecipeRateLimit !== undefined
        ? { publicRecipeRateLimit: deps.publicRecipeRateLimit }
        : {}),
    }),
    createOwnerOverrideGuard(),
  ];
}
