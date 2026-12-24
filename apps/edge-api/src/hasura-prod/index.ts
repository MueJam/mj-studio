import { Hono } from "hono";
import { type PasswordHasher, registerHasuraProdAuthRoutes } from "./auth-routes";
import { createHasuraClient } from "./client";
import { type HasuraProdConfig, loadHasuraProdConfig } from "./config";
import { registerHasuraProdDataRoutes } from "./data-routes";

export interface HasuraProdRuntime {
  readonly app: Hono;
  readonly config: HasuraProdConfig;
}

/**
 * Shared Production Hasura runtime matching the Muejam Ecosystem blueprint:
 * - Connects directly to Production Hasura (`auth.users`, `Voice_Studio.*`, read-only `libaray.*`).
 * - Verifies `bcryptjs` cost-10 hashes and issues exact Hasura HS256 JWTs in HttpOnly `token` cookie.
 * - Zero local PostgreSQL required; zero destructive migrations.
 */
export function createHasuraProdRuntime(
  env: Record<string, string | undefined>,
  hasher: PasswordHasher,
  fetchImpl: typeof fetch = fetch,
): HasuraProdRuntime {
  const config = loadHasuraProdConfig(env);
  const hasura = createHasuraClient(config, fetchImpl);
  const app = new Hono();

  app.onError((_err, c) =>
    c.json({ error: { code: "internal_error", message: "Request failed." } }, 500),
  );

  registerHasuraProdAuthRoutes(app, config, hasura, hasher);
  registerHasuraProdDataRoutes(app, config, hasura);
  return { app, config };
}

export type { PasswordHasher } from "./auth-routes";
export { type HasuraProdConfig, loadHasuraProdConfig } from "./config";
export { signHasuraJwt, verifyHasuraJwt } from "./jwt";
