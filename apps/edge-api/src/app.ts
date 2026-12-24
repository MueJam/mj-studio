import type { Hono } from "hono";
import type { BetterAuthBridge } from "./auth/better-auth";
import type { EdgeSecurityConfig } from "./auth/config";
import { AUTH_PUBLIC_ROUTES, type AuthHandlersOptions, createAuthHandlers } from "./auth/handlers";
import type { PublicRouteRule } from "./middleware/public-routes";
import { createEdgeSecurityApp } from "./middleware/security-pipeline";
import type { EdgeEnv } from "./middleware/types";
import { type AdminPaymentHandlerDeps, registerAdminPaymentRoutes } from "./routes/admin-payments";
import { type AiPlanDeps, registerAiRoutes } from "./routes/ai";
import {
  type AuditThumbnailRouteDeps,
  registerAuditThumbnailRoutes,
} from "./routes/ai/audit-thumbnail";
import {
  type CaptionsMotionRouteDeps,
  registerCaptionsMotionRoutes,
} from "./routes/ai/captions-motion";
import { type AiCompatRouteDeps, registerAiCompatRoutes } from "./routes/ai/compat";
import {
  type CreativeBrainRouteDeps,
  registerCreativeBrainRoutes,
} from "./routes/ai/creative-brain";
import { type DirectorRouteDeps, registerDirectorRoutes } from "./routes/ai/director";
import { type DirectorJobsRouteDeps, registerDirectorJobRoutes } from "./routes/ai/director-jobs";
import {
  type EditingAssetsRouteDeps,
  registerEditingAssetsRoutes,
} from "./routes/ai/editing-assets";
import { type EditingPlanRouteDeps, registerEditingPlanRoutes } from "./routes/ai/editing-plan";
import { type EditingTextRouteDeps, registerEditingTextRoutes } from "./routes/ai/editing-text";
import { type AssetProxyDeps, registerAssetProxyRoutes } from "./routes/asset-proxy";
import { type AudioProxyDeps, registerAudioProxyRoutes } from "./routes/audio-proxy";
import {
  AUTH_COMPAT_PUBLIC_ROUTES,
  type AuthCompatDeps,
  registerAuthCompatRoutes,
} from "./routes/auth-compat";
import {
  AUTH_EXTRAS_PUBLIC_ROUTES,
  type AuthExtrasDeps,
  registerAuthExtrasRoutes,
  registerAuthOtpRoutes,
} from "./routes/auth-extras";
import {
  BILLING_PUBLIC_ROUTES,
  type BillingHandlerDeps,
  registerBillingRoutes,
} from "./routes/billing";
import {
  CENTRAL_PAY_PUBLIC_ROUTES,
  type CentralPayHandlerDeps,
  registerCentralPayRoutes,
} from "./routes/billing/central-pay";
import {
  type ManualPaymentHandlerDeps,
  registerManualPaymentRoutes,
} from "./routes/billing/manual-payments";
import { type BrandKitHandlerDeps, registerBrandKitRoutes } from "./routes/brand-kits";
import { type CreationChatRouteDeps, registerCreationChatRoutes } from "./routes/creation-chat";
import { type DemoHandoffRouteDeps, registerDemoHandoffRoutes } from "./routes/demo-handoff";
import { type EffectsRouteDeps, registerEffectsRoutes } from "./routes/effects";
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
import { type MfaHandlerDeps, registerMfaRoutes } from "./routes/mfa";
import { type ProfileHandlerDeps, registerProfileRoutes } from "./routes/profile";
import { type ProjectCompatDeps, registerProjectCompatRoutes } from "./routes/project-compat";
import { type IProjectsRepository, registerProjectsRoutes } from "./routes/projects";
import { type IRecipesRepository, registerRecipesRoutes } from "./routes/recipes";
import { type RenderRouteDeps, registerRenderRoutes } from "./routes/render";
import { registerTemplatesRoutes, type TemplatesRouteDeps } from "./routes/templates";
import { registerToolsRoutes, type ToolsRouteDeps } from "./routes/tools";
import {
  registerTranscriptRoutes,
  TRANSCRIPT_PUBLIC_ROUTES,
  type TranscriptRouteDeps,
} from "./routes/transcript";
import { registerUploadCompatRoutes, type UploadCompatDeps } from "./routes/upload-compat";
import { type IUsageReader, registerUsageRoutes } from "./routes/usage";
import { registerVoiceRoutes, type VoiceRouteDeps } from "./routes/voice";
import { registerYouTubeRoutes, type YouTubeRouteDeps } from "./routes/youtube";

export interface MuejamEdgeAppDeps {
  readonly securityConfig: EdgeSecurityConfig;
  readonly nowFn?: () => number;
  readonly betterAuth?: BetterAuthBridge;
  readonly ai?: AiPlanDeps;
  readonly auth?: AuthHandlersOptions;
  readonly authExtras?: AuthExtrasDeps;
  readonly mfa?: MfaHandlerDeps;
  readonly authCompat?: AuthCompatDeps;
  readonly profile?: ProfileHandlerDeps;
  readonly projectsRepo?: IProjectsRepository;
  readonly projectCompat?: ProjectCompatDeps;
  readonly recipesRepo?: IRecipesRepository;
  readonly media?: MediaHandlerDeps;
  readonly uploadCompat?: UploadCompatDeps;
  readonly assetProxy?: AssetProxyDeps;
  readonly audioProxy?: AudioProxyDeps;
  readonly brandKits?: BrandKitHandlerDeps;
  readonly templates?: TemplatesRouteDeps;
  readonly effects?: EffectsRouteDeps;
  readonly billing?: BillingHandlerDeps;
  readonly centralPay?: CentralPayHandlerDeps;
  readonly manualPayments?: ManualPaymentHandlerDeps;
  readonly adminPayments?: AdminPaymentHandlerDeps;
  readonly usageReader?: IUsageReader;
  readonly voice?: VoiceRouteDeps;
  readonly transcript?: TranscriptRouteDeps;
  readonly tools?: ToolsRouteDeps;
  readonly creativeBrain?: CreativeBrainRouteDeps;
  readonly director?: DirectorRouteDeps;
  readonly directorJobs?: DirectorJobsRouteDeps;
  readonly editingPlan?: EditingPlanRouteDeps;
  readonly editingAssets?: EditingAssetsRouteDeps;
  readonly editingText?: EditingTextRouteDeps;
  readonly captionsMotion?: CaptionsMotionRouteDeps;
  readonly auditThumbnail?: AuditThumbnailRouteDeps;
  readonly aiCompat?: AiCompatRouteDeps;
  readonly creationChat?: CreationChatRouteDeps;
  readonly demoHandoff?: DemoHandoffRouteDeps;
  readonly youtube?: YouTubeRouteDeps;
  readonly render?: RenderRouteDeps;
  readonly graphql?: GraphqlProxyConfig;
  readonly health?: HealthRouteOptions;
  readonly cron?: InternalCronDeps;
}

function collectPublicRoutes(deps: MuejamEdgeAppDeps): PublicRouteRule[] {
  const routes: PublicRouteRule[] = [...HEALTH_PUBLIC_ROUTES];
  if (deps.auth !== undefined && deps.betterAuth === undefined) {
    routes.push(...AUTH_PUBLIC_ROUTES);
  }
  if (deps.authExtras !== undefined) {
    routes.push(...AUTH_EXTRAS_PUBLIC_ROUTES);
  }
  if (deps.authCompat !== undefined) routes.push(...AUTH_COMPAT_PUBLIC_ROUTES);
  if (deps.billing !== undefined) routes.push(...BILLING_PUBLIC_ROUTES);
  if (deps.centralPay !== undefined) routes.push(...CENTRAL_PAY_PUBLIC_ROUTES);
  if (deps.transcript !== undefined) routes.push(...TRANSCRIPT_PUBLIC_ROUTES);
  if (deps.graphql !== undefined) routes.push(...GRAPHQL_PUBLIC_ROUTES);
  if (deps.cron !== undefined) routes.push(...CRON_PUBLIC_ROUTES);
  return routes;
}

function registerMfaRouteGroup(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.mfa === undefined) return;
  const resolveSession = deps.mfa.resolveSession ?? deps.betterAuth?.resolveSession;
  registerMfaRoutes(app, {
    ...deps.mfa,
    appOrigin: deps.mfa.appOrigin ?? deps.securityConfig.appOrigin,
    ...(resolveSession !== undefined ? { resolveSession } : {}),
  });
}

function registerAuthCompatGroup(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.authCompat === undefined) return;
  registerAuthCompatRoutes(app, {
    ...(deps.authExtras !== undefined ? { authExtras: deps.authExtras } : {}),
    ...(deps.auth !== undefined ? { auth: deps.auth } : {}),
    ...(deps.betterAuth !== undefined ? { betterAuth: deps.betterAuth } : {}),
    ...deps.authCompat,
    appOrigin: deps.authCompat.appOrigin ?? deps.securityConfig.appOrigin,
  });
}

function registerLegacyAuthRoutes(app: Hono<EdgeEnv>, auth: AuthHandlersOptions): void {
  const h = createAuthHandlers(auth);
  app.post("/api/auth/refresh", h.refresh);
  app.post("/api/auth/logout", h.logout);
  app.post("/api/auth/sign-in", h.signIn);
  app.post("/api/auth/sign-up", h.signUp);
  app.post("/api/auth/forgot-password", h.forgotPassword);
  app.get("/api/auth/oauth/:provider/start", h.oauthStart);
  app.get("/api/auth/oauth/:provider/callback", h.oauthCallback);
}

function registerAuthGroup(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  registerMfaRouteGroup(app, deps);
  registerAuthCompatGroup(app, deps);
  const betterAuth = deps.betterAuth;
  if (betterAuth !== undefined) {
    if (deps.authExtras !== undefined) registerAuthOtpRoutes(app, deps.authExtras);
    app.all("/api/auth/*", (c) => betterAuth.handler(c.req.raw));
  } else {
    if (deps.auth !== undefined) registerLegacyAuthRoutes(app, deps.auth);
    if (deps.authExtras !== undefined) registerAuthExtrasRoutes(app, deps.authExtras);
  }
  if (deps.profile !== undefined) {
    registerProfileRoutes(app, {
      ...deps.profile,
      appOrigin: deps.profile.appOrigin ?? deps.securityConfig.appOrigin,
    });
  }
}

function registerContentRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.projectsRepo !== undefined) registerProjectsRoutes(app, deps.projectsRepo);
  if (deps.projectCompat !== undefined) registerProjectCompatRoutes(app, deps.projectCompat);
  if (deps.recipesRepo !== undefined) registerRecipesRoutes(app, deps.recipesRepo);
  if (deps.media !== undefined) registerMediaRoutes(app, deps.media);
  if (deps.uploadCompat !== undefined) registerUploadCompatRoutes(app, deps.uploadCompat);
  if (deps.assetProxy !== undefined) registerAssetProxyRoutes(app, deps.assetProxy);
  if (deps.audioProxy !== undefined) registerAudioProxyRoutes(app, deps.audioProxy);
  if (deps.brandKits !== undefined) registerBrandKitRoutes(app, deps.brandKits);
  if (deps.templates !== undefined) registerTemplatesRoutes(app, deps.templates);
  if (deps.effects !== undefined) registerEffectsRoutes(app, deps.effects);
}

function registerGraphqlRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.graphql === undefined) return;
  const resolveSession = deps.graphql.resolveSession ?? deps.betterAuth?.resolveSession;
  registerGraphqlProxyRoutes(app, {
    ...deps.graphql,
    ...(resolveSession !== undefined ? { resolveSession } : {}),
  });
}

function registerBillingAndUsageRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.billing !== undefined) registerBillingRoutes(app, deps.billing);
  if (deps.centralPay !== undefined) registerCentralPayRoutes(app, deps.centralPay);
  if (deps.manualPayments !== undefined) registerManualPaymentRoutes(app, deps.manualPayments);
  if (deps.adminPayments !== undefined) registerAdminPaymentRoutes(app, deps.adminPayments);
  if (deps.usageReader !== undefined) registerUsageRoutes(app, deps.usageReader);
}

function registerAiEditingRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.editingPlan !== undefined) registerEditingPlanRoutes(app, deps.editingPlan);
  if (deps.editingAssets !== undefined) registerEditingAssetsRoutes(app, deps.editingAssets);
  if (deps.editingText !== undefined) registerEditingTextRoutes(app, deps.editingText);
  if (deps.captionsMotion !== undefined) registerCaptionsMotionRoutes(app, deps.captionsMotion);
  if (deps.auditThumbnail !== undefined) registerAuditThumbnailRoutes(app, deps.auditThumbnail);
  if (deps.aiCompat !== undefined) registerAiCompatRoutes(app, deps.aiCompat);
}

function registerAiAndMediaRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  if (deps.voice !== undefined) registerVoiceRoutes(app, deps.voice);
  if (deps.transcript !== undefined) registerTranscriptRoutes(app, deps.transcript);
  if (deps.tools !== undefined) registerToolsRoutes(app, deps.tools);
  if (deps.creativeBrain !== undefined) registerCreativeBrainRoutes(app, deps.creativeBrain);
  if (deps.director !== undefined) registerDirectorRoutes(app, deps.director);
  if (deps.directorJobs !== undefined) registerDirectorJobRoutes(app, deps.directorJobs);
  registerAiEditingRoutes(app, deps);
  if (deps.creationChat !== undefined) registerCreationChatRoutes(app, deps.creationChat);
  if (deps.demoHandoff !== undefined) registerDemoHandoffRoutes(app, deps.demoHandoff);
  if (deps.ai !== undefined) registerAiRoutes(app, deps.ai);
}

function registerFeatureRoutes(app: Hono<EdgeEnv>, deps: MuejamEdgeAppDeps): void {
  registerContentRoutes(app, deps);
  registerBillingAndUsageRoutes(app, deps);
  registerAiAndMediaRoutes(app, deps);
  if (deps.youtube !== undefined) registerYouTubeRoutes(app, deps.youtube);
  if (deps.render !== undefined) registerRenderRoutes(app, deps.render);
  registerGraphqlRoutes(app, deps);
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
