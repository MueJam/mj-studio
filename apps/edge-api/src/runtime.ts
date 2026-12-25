import { createDb, createDrizzleLedgerExecutor, sql } from "@muejam/db";
import type { Hono } from "hono";
import { createMuejamEdgeApp, type MuejamEdgeAppDeps } from "./app";
import { createBetterAuthRuntime } from "./auth/better-auth";
import { loadEdgeSecurityConfig } from "./auth/config";
import { createOtpEmailAdapter, createUnifiedEmailSender } from "./auth/email-sender";
import { createHasuraProdRuntime, type PasswordHasher } from "./hasura-prod";
import { createDrizzleAuthExtrasStore } from "./repositories/auth-extras";
import { createDrizzleMfaRepository } from "./repositories/mfa";
import { createDrizzleProfileRepository } from "./repositories/profile";
import { createDrizzleProjectsRepository } from "./repositories/projects";
import { createDrizzleRecipesRepository } from "./repositories/recipes";
import { createDrizzleUsageReader } from "./repositories/usage";
import type { AiPlanDeps } from "./routes/ai";
import type { BillingHandlerDeps } from "./routes/billing";
import { createDrizzleBillingAccountReader } from "./routes/billing/account-reader";
import { createPaymobBillingAdapter } from "./routes/billing/adapter";
import { loadBillingConfig } from "./routes/billing/catalog";
import { createDrizzleBrandKitRepository } from "./routes/brand-kits/repository";
import { AUTHENTICATED_GRAPHQL_OPERATIONS, type GraphqlProxyConfig } from "./routes/graphql";
import type { InternalCronDeps } from "./routes/internal-cron";
import { createDrizzleMediaRepository } from "./routes/media/repository";
import {
  createWasabiStorageAdapter,
  type IObjectStorageAdapter,
  loadWasabiConfig,
} from "./routes/media/wasabi-adapter";

export type EdgeBackendMode = "drizzle" | "hasura-prod";

export interface EdgeRuntime {
  readonly mode: EdgeBackendMode;
  readonly app: ReturnType<typeof createMuejamEdgeApp> | Hono;
}

export interface EdgeRuntimeOptions {
  readonly hasuraPasswordHasher?: PasswordHasher;
  readonly hasuraFetchImpl?: typeof fetch;
  readonly hasuraStorage?: IObjectStorageAdapter | null;
}

/**
 * Selects the backend runtime explicitly via `MUEJAM_BACKEND_MODE`.
 * Defaults to `"drizzle"` so existing PostgreSQL/Better Auth deployments are unchanged.
 */
export function resolveBackendMode(env: Record<string, string | undefined>): EdgeBackendMode {
  return env.MUEJAM_BACKEND_MODE?.trim().toLowerCase() === "hasura-prod"
    ? "hasura-prod"
    : "drizzle";
}

function hasAll(env: Record<string, string | undefined>, names: readonly string[]): boolean {
  return names.every((name) => (env[name]?.trim().length ?? 0) > 0);
}

/**
 * Production composition root for the Muejam edge API.
 * - When `MUEJAM_BACKEND_MODE=hasura-prod`, mounts the shared Production Hasura runtime
 *   (`auth.users`, `Voice_Studio.*`, read-only `libaray.*`, CAS `blocks_json`, key-safe Wasabi proxy).
 * - Otherwise runs PostgreSQL (`DATABASE_URL`) + Better Auth + Drizzle repositories.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: composition root wires all optional subsystems explicitly
export function createEdgeRuntime(
  env: Record<string, string | undefined>,
  options: EdgeRuntimeOptions = {},
): EdgeRuntime {
  if (resolveBackendMode(env) === "hasura-prod") {
    const prod = createHasuraProdRuntime(env, options.hasuraPasswordHasher, {
      ...(options.hasuraFetchImpl !== undefined ? { fetchImpl: options.hasuraFetchImpl } : {}),
      ...(options.hasuraStorage !== undefined ? { storage: options.hasuraStorage } : {}),
    });
    return { mode: "hasura-prod", app: prod.app };
  }
  const securityConfig = loadEdgeSecurityConfig(env);
  const databaseUrl = env.DATABASE_URL?.trim() ?? "";
  const db = createDb(databaseUrl);
  const storage = createWasabiStorageAdapter(loadWasabiConfig(env));
  const emailSender = createUnifiedEmailSender(env);
  const betterAuthBridge = createBetterAuthRuntime({
    db,
    env,
    emailSender,
  });
  const authExtras = {
    store: createDrizzleAuthExtrasStore(db, {
      ...(betterAuthBridge.resetPasswordByEmail !== undefined
        ? { onResetPasswordByEmail: betterAuthBridge.resetPasswordByEmail }
        : {}),
    }),
    email: createOtpEmailAdapter(emailSender),
  };
  const mfaKeyRaw = env.MFA_ENCRYPTION_KEY?.trim() ?? "";
  const mfaKeyBytes =
    mfaKeyRaw.length > 0 ? Uint8Array.from(atob(mfaKeyRaw), (ch) => ch.charCodeAt(0)) : null;
  const mfa =
    mfaKeyBytes !== null && mfaKeyBytes.byteLength === 32
      ? {
          repo: createDrizzleMfaRepository(db),
          encryptionKey: mfaKeyBytes,
          appOrigin: securityConfig.appOrigin,
          resolveSession: betterAuthBridge.resolveSession,
        }
      : undefined;
  const projectsRepo = createDrizzleProjectsRepository(db);
  const recipesRepo = createDrizzleRecipesRepository(db);
  const usageReader = createDrizzleUsageReader(db);
  const mediaRepo = createDrizzleMediaRepository(db);
  const brandKitRepo = createDrizzleBrandKitRepository(db);

  const hasuraUrl = env.HASURA_GRAPHQL_URL?.trim() ?? "";
  const hasuraSecret = env.HASURA_JWT_SECRET?.trim() ?? "";
  const STUDIO_AUTHENTICATED_GRAPHQL_OPS = new Set([
    ...AUTHENTICATED_GRAPHQL_OPERATIONS,
    "ListPublishedTemplates",
    "ListEgyptianVoices",
    "ListMyTemplates",
    "ListMyFolders",
    "ListMyToolGenerations",
    "ListMyYoutubeChannels",
    "ListMyYoutubeJobs",
  ]);
  const graphql: GraphqlProxyConfig | undefined =
    hasuraUrl.length > 0 && hasuraSecret.length > 0
      ? {
          hasuraEndpoint: hasuraUrl,
          hasuraJwtSecret: hasuraSecret,
          resolveSession: betterAuthBridge.resolveSession,
          allowedAuthenticatedOps: STUDIO_AUTHENTICATED_GRAPHQL_OPS,
        }
      : undefined;

  const billingEnv = [
    "PAYMOB_API_KEY",
    "PAYMOB_HMAC_SECRET",
    "PAYMOB_INTEGRATION_ID",
    "PAYMOB_WALLET_INTEGRATION_ID",
    "PAYMOB_IFRAME_ID",
  ] as const;
  let billing: BillingHandlerDeps | undefined;
  if (hasAll(env, billingEnv)) {
    const billingConfig = loadBillingConfig(env);
    billing = {
      config: billingConfig,
      adapter: createPaymobBillingAdapter({ config: billingConfig }),
      accountReader: createDrizzleBillingAccountReader(db),
      ledgerExecutor: createDrizzleLedgerExecutor(db),
    };
  }

  const ai: AiPlanDeps | undefined =
    (env.AI_API_KEY?.trim().length ?? 0) > 0 && (env.AI_MODEL?.trim().length ?? 0) > 0
      ? {
          apiKey: env.AI_API_KEY?.trim() ?? "",
          baseUrl: env.AI_API_BASE_URL?.trim() || "https://api.openai.com/v1",
          model: env.AI_MODEL?.trim() ?? "",
        }
      : undefined;

  const cronSecret = env.CRON_SECRET?.trim() ?? "";
  const cron: InternalCronDeps | undefined =
    cronSecret.length >= 16
      ? {
          cronSecret,
          ledgerExecutor: createDrizzleLedgerExecutor(db),
        }
      : undefined;

  const deps: MuejamEdgeAppDeps = {
    securityConfig,
    betterAuth: betterAuthBridge,
    authExtras,
    authCompat: {
      authExtras,
      betterAuth: betterAuthBridge,
      appOrigin: securityConfig.appOrigin,
    },
    ...(mfa !== undefined ? { mfa } : {}),
    projectsRepo,
    recipesRepo,
    usageReader,
    profile: { repo: createDrizzleProfileRepository(db), storage },
    media: { repo: mediaRepo, storage },
    assetProxy: { repo: mediaRepo, storage },
    brandKits: { repo: brandKitRepo, storage },
    health: {
      probes: [
        {
          name: "postgres",
          check: async () => {
            await db.execute(sql`SELECT 1`);
            return true;
          },
        },
      ],
    },
    ...(graphql !== undefined ? { graphql } : {}),
    ...(billing !== undefined ? { billing } : {}),
    ...(ai !== undefined ? { ai } : {}),
    ...(cron !== undefined ? { cron } : {}),
  };

  return { mode: "drizzle", app: createMuejamEdgeApp(deps) };
}
