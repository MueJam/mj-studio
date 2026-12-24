import type { Hono } from "hono";
import type { BetterAuthBridge } from "./auth/better-auth";
import type { EdgeSecurityConfig } from "./auth/config";
import { AUTH_PUBLIC_ROUTES, type AuthHandlersOptions, createAuthHandlers } from "./auth/handlers";
import type { PublicRouteRule } from "./middleware/public-routes";
import { createEdgeSecurityApp } from "./middleware/security-pipeline";
import type { EdgeEnv } from "./middleware/types";
import { type AiPlanDeps, registerAiRoutes } from "./routes/ai";
import { type AssetProxyDeps, registerAssetProxyRoutes } from "./routes/asset-proxy";
import {
  AUTH_EXTRAS_PUBLIC_ROUTES,
  type AuthExtrasDeps,
  registerAuthExtrasRoutes,
} from "./routes/auth-extras";
import {
  BILLING_PUBLIC_ROUTES,
  type BillingHandlerDeps,
  registerBillingRoutes,
} from "./routes/billing";
import { type BrandKitHandlerDeps, registerBrandKitRoutes } from "./routes/brand-kits";
import {
  GRAPHQL_PUBLIC_ROUTES,
  type GraphqlProxyConfig,
  registerGraphqlProxyRoutes,
} from "./routes/graphql";
import {
  HEALTH_PUBLIC_ROUTES,
  type HealthRouteOptions,
  registerHealthRoutes,
} from "./routes/health";
import {
  CRON_PUBLIC_ROUTES,
  type InternalCronDeps,
  registerInternalCronRoutes,
} from "./routes/internal-cron";
import { type MediaHandlerDeps, registerMediaRoutes } from "./routes/media";
import { type ProfileHandlerDeps, registerProfileRoutes } from "./routes/profile";
import { type IProjectsRepository, registerProjectsRoutes } from "./routes/projects";
import { type IRecipesRepository, registerRecipesRoutes } from "./routes/recipes";
import { type IUsageReader, registerUsageRoutes } from "./routes/usage";

export interface MuejamEdgeAppDeps {
  readonly securityConfig: EdgeSecurityConfig;
  readonly nowFn?: () => number;
  readonly betterAuth?: BetterAuthBridge;
  readonly ai?: AiPlanDeps;
  readonly auth?: AuthHandlersOptions;
  readonly authExtras?: AuthExtrasDeps;
  readonly profile?: ProfileHandlerDeps;
  readonly projectsRepo?: IProjectsRepository;
  readonly recipesRepo?: IRecipesRepository;
  readonly media?: MediaHandlerDeps;
  readonly assetProxy?: AssetProxyDeps;
  readonly brandKits?: BrandKitHandlerDeps;
  readonly billing?: BillingHandlerDeps;
  readonly usageReader?: IUsageReader;
  readonly graphql?: GraphqlProxyConfig;
  readonly health?: HealthRouteOptions;
  readonly cron?: InternalCronDeps;
}

function collectPublicRoutes(deps: MuejamEdgeAppDeps): PublicRouteRule[] {
  const routes: PublicRouteRule[] = [...HEALTH_PUBLIC_ROUTES];
  if (deps.auth !== undefined) routes.push(...AUTH_PUBLIC_ROUTES);
  if (deps.authExtras !== undefined) routes.push(...AUTH_EXTRAS_PUBLIC_ROUTES);
  if (deps.billing !== undefined) routes.push(...BILLING_PUBLIC_ROUTES);
  if (deps.graphql !== undefined) routes.push(...GRAPHQL_PUBLIC_ROUTES);
  if (deps.cron !== undefined) routes.push(...CRON_PUBLIC_ROUTES);
  return routes;
}

function registerAuthGroup(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  const betterAuth = deps.betterAuth;
  if (betterAuth !== undefined) {
    app.all("/api/auth/*", (c) => betterAuth.handler(c.req.raw));
  } else if (deps.auth !== undefined) {
    const h = createAuthHandlers(deps.auth);
    app.post("/api/auth/refresh", h.refresh);
    app.post("/api/auth/logout", h.logout);
    app.post("/api/auth/sign-in", h.signIn);
    app.post("/api/auth/sign-up", h.signUp);
    app.post("/api/auth/forgot-password", h.forgotPassword);
    app.get("/api/auth/oauth/:provider/start", h.oauthStart);
    app.get("/api/auth/oauth/:provider/callback", h.oauthCallback);
  }
  if (deps.authExtras !== undefined) registerAuthExtrasRoutes(app, deps.authExtras);
  if (deps.profile !== undefined) registerProfileRoutes(app, deps.profile);
}

function registerContentRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.projectsRepo !== undefined) registerProjectsRoutes(app, deps.projectsRepo);
  if (deps.recipesRepo !== undefined) registerRecipesRoutes(app, deps.recipesRepo);
  if (deps.media !== undefined) registerMediaRoutes(app, deps.media);
  if (deps.assetProxy !== undefined) registerAssetProxyRoutes(app, deps.assetProxy);
  if (deps.brandKits !== undefined) registerBrandKitRoutes(app, deps.brandKits);
}

function registerGraphqlRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.graphql === undefined) return;
  const resolveSession = deps.graphql.resolveSession ?? deps.betterAuth?.resolveSession;
  registerGraphqlProxyRoutes(app, {
    ...deps.graphql,
    ...(resolveSession !== undefined ? { resolveSession } : {}),
  });
}

function registerFeatureRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  registerContentRoutes(app, deps);
  if (deps.billing !== undefined) registerBillingRoutes(app, deps.billing);
  if (deps.usageReader !== undefined) registerUsageRoutes(app, deps.usageReader);
  registerGraphqlRoutes(app, deps);
  if (deps.ai !== undefined) registerAiRoutes(app, deps.ai);
  if (deps.cron !== undefined) registerInternalCronRoutes(app, deps.cron);
}

/**
 * Unified Hono composition root for Muejam Studio (`Hasura + Wasabi + Paymob + GraphQL`).
 * Applies default-deny auth, CSRF origin check, body limits, and owner-override guards globally.
 */
export function createMuejamEdgeApp(deps: MuejamEdgeAppDeps): Hono<EdgeEnv> {
  const app = createEdgeSecurityApp({
    config: deps.securityConfig,
    extraPublicRoutes: collectPublicRoutes(deps),
    ...(deps.betterAuth !== undefined
      ? {
          publicPrefixes: ["/api/auth/"],
          verifySession: deps.betterAuth.resolveSession,
        }
      : {}),
    ...(deps.nowFn !== undefined ? { nowFn: deps.nowFn } : {}),
  });
  registerHealthRoutes(app, deps.health);
  registerAuthGroup(app, deps);
  registerFeatureRoutes(app, deps);
  return app;
}
