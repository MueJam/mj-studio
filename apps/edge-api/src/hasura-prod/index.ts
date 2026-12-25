import { Hono } from "hono";
import {
  createWasabiStorageAdapter,
  type IObjectStorageAdapter,
} from "../routes/media/wasabi-adapter";
import { type PasswordHasher, registerHasuraProdAuthRoutes } from "./auth-routes";
import { createBcryptPasswordHasher } from "./bcrypt-hasher";
import { createHasuraClient } from "./client";
import { type HasuraProdConfig, loadHasuraProdConfig } from "./config";
import { registerHasuraProdDataRoutes } from "./data-routes";

export interface HasuraProdRuntime {
  readonly app: Hono;
  readonly config: HasuraProdConfig;
}

export interface CreateHasuraProdOptions {
  readonly fetchImpl?: typeof fetch;
  readonly storage?: IObjectStorageAdapter | null;
}

/** Fail-closed default hasher when no bcryptjs adapter is injected. */
export function createUnavailablePasswordHasher(): PasswordHasher {
  const err = () =>
    new Error(
      "Bcrypt password hasher is not configured. Provide options.hasuraPasswordHasher backed by bcryptjs (cost 10).",
    );
  return {
    async hash() {
      throw err();
    },
    async verify() {
      throw err();
    },
  };
}

function resolveWasabiStorage(
  config: HasuraProdConfig,
  override: IObjectStorageAdapter | null | undefined,
): IObjectStorageAdapter | null {
  if (override !== undefined) return override;
  if (config.wasabi === null) return null;
  return createWasabiStorageAdapter({
    bucket: config.wasabi.bucket,
    accessKeyId: config.wasabi.accessKeyId,
    secretAccessKey: config.wasabi.secretAccessKey,
    region: config.wasabi.region,
    endpointOrigin: config.wasabi.endpoint,
  });
}

/**
 * Shared Production Hasura runtime matching the Muejam Ecosystem blueprint:
 * - Connects directly to Production Hasura (`auth.users`, `Voice_Studio.*`, read-only `libaray.*`).
 * - Verifies `bcryptjs` cost-10 hashes and issues exact Hasura HS256 JWTs in HttpOnly `token` cookie.
 * - Zero local PostgreSQL required; zero destructive migrations.
 */
export function createHasuraProdRuntime(
  env: Record<string, string | undefined>,
  hasher: PasswordHasher = createBcryptPasswordHasher(),
  fetchImplOrOptions: typeof fetch | CreateHasuraProdOptions = fetch,
): HasuraProdRuntime {
  const opts: CreateHasuraProdOptions =
    typeof fetchImplOrOptions === "function"
      ? { fetchImpl: fetchImplOrOptions }
      : fetchImplOrOptions;
  const config = loadHasuraProdConfig(env);
  const hasura = createHasuraClient(config, opts.fetchImpl ?? fetch);
  const storage = resolveWasabiStorage(config, opts.storage);
  const app = new Hono();

  app.onError((_err, c) =>
    c.json({ error: { code: "internal_error", message: "Request failed." } }, 500),
  );

  registerHasuraProdAuthRoutes(app, config, hasura, hasher);
  registerHasuraProdDataRoutes(app, config, hasura, storage);
  return { app, config };
}

export type { PasswordHasher } from "./auth-routes";
export { createBcryptPasswordHasher, DEFAULT_BCRYPT_COST } from "./bcrypt-hasher";
export { readBlocksRevision } from "./blocks-cas";
export { type HasuraProdConfig, loadHasuraProdConfig } from "./config";
export { signHasuraJwt, verifyHasuraJwt } from "./jwt";
export {
  extractLegacyStudioObjectKey,
  parseLegacyStudioObjectKey,
} from "./wasabi-key-proxy";
