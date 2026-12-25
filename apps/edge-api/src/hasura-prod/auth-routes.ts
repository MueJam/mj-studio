import type { Context, Hono } from "hono";
import { z } from "zod";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import type { HasuraClient } from "./client";
import type { HasuraProdConfig } from "./config";
import {
  buildClearTokenCookieHeader,
  buildTokenCookieHeader,
  DEFAULT_JWT_TTL_SEC,
  extractTokenFromHeaders,
  REMEMBER_ME_JWT_TTL_SEC,
  signHasuraJwt,
  type VerifiedHasuraIdentity,
  verifyHasuraJwt,
} from "./jwt";

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

const GET_USER_BY_EMAIL_QUERY = `
query GetUserByEmail($email: citext!) {
  auth_users(where: { email: { _eq: $email } }, limit: 1) {
    id
    display_name
    email
    avatar_url
    email_verified
    disabled
    password_hash
    default_role
    metadata
    user_roles { role }
  }
}
`;

const GET_USER_BY_ID_QUERY = `
query GetUserById($id: uuid!) {
  auth_users_by_pk(id: $id) {
    id
    display_name
    email
    avatar_url
    email_verified
    disabled
    default_role
    metadata
    user_roles { role }
  }
}
`;

const INSERT_USER_MUTATION = `
mutation RegisterUser($object: auth_users_insert_input!) {
  insert_auth_users_one(object: $object) {
    id
    email
    display_name
    default_role
  }
}
`;

interface HasuraAuthUserRow {
  readonly id: string;
  readonly display_name: string | null;
  readonly email: string;
  readonly avatar_url: string | null;
  readonly email_verified: boolean;
  readonly disabled: boolean;
  readonly password_hash?: string | null;
  readonly default_role: string | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly user_roles?: readonly { readonly role: string }[];
}

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(512),
  rememberMe: z.boolean().optional(),
});

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(128),
  name: z.string().trim().min(1).max(120).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  phoneNumber: z.string().trim().max(40).optional(),
});

function toPublicUser(row: HasuraAuthUserRow, mfaEnabled = false) {
  const roles = Array.from(
    new Set([
      ...(row.user_roles?.map((r) => r.role) ?? []),
      ...(row.default_role ? [row.default_role] : ["user"]),
    ]),
  );
  return {
    id: row.id,
    name: row.display_name ?? row.email.split("@")[0] ?? "Creator",
    displayName: row.display_name ?? row.email.split("@")[0] ?? "Creator",
    email: row.email,
    image: row.avatar_url ?? null,
    avatarUrl: row.avatar_url ?? null,
    emailVerified: Boolean(row.email_verified),
    mfaEnabled,
    roles,
  };
}

async function readJsonBody<T>(c: Context, schema: z.ZodType<T>): Promise<T | Response> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return jsonError(400, "invalid_json", "Request body must be valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Please check the required fields.");
}

export async function resolveProdIdentity(
  c: Context,
  config: HasuraProdConfig,
): Promise<VerifiedHasuraIdentity | null> {
  const token = extractTokenFromHeaders(c.req.raw.headers);
  if (token === null) return null;
  return verifyHasuraJwt(token, config.jwtSecretKey, {
    superAdminUserId: config.superAdminUserId,
  });
}

async function handleSignIn(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  hasher: PasswordHasher,
): Promise<Response> {
  const body = await readJsonBody(c, loginSchema);
  if (body instanceof Response) return body;
  const email = body.email.toLowerCase();
  const data = await hasura.adminGraphql<{ auth_users: readonly HasuraAuthUserRow[] }>(
    GET_USER_BY_EMAIL_QUERY,
    { email },
  );
  const user = data.auth_users[0];
  if (user === undefined || !user.password_hash) {
    return jsonError(401, "invalid_credentials", "Invalid email or password.");
  }
  if (user.disabled) {
    return jsonError(403, "account_disabled", "This account is disabled.");
  }
  const ok = await hasher.verify(body.password, user.password_hash);
  if (!ok) {
    return jsonError(401, "invalid_credentials", "Invalid email or password.");
  }
  if (config.superAdminUserId !== null && user.id === config.superAdminUserId) {
    return jsonError(
      403,
      "mfa_required",
      "Super Admin accounts require TOTP MFA verification before session issuance.",
    );
  }
  const pub = toPublicUser(user);
  const defaultRole = user.default_role ?? "user";
  const maxAgeSec = body.rememberMe === true ? REMEMBER_ME_JWT_TTL_SEC : DEFAULT_JWT_TTL_SEC;
  const jwt = await signHasuraJwt({
    secretKey: config.jwtSecretKey,
    userId: user.id,
    allowedRoles: pub.roles,
    defaultRole,
    expiresInSec: maxAgeSec,
  });
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "set-cookie": buildTokenCookieHeader(jwt, maxAgeSec, config.isProduction),
  });
  return new Response(JSON.stringify({ user: pub, token: undefined }), { status: 200, headers });
}

async function createRegisterResponse(
  config: HasuraProdConfig,
  created: { id: string; email: string; display_name: string },
): Promise<Response> {
  const jwt = await signHasuraJwt({
    secretKey: config.jwtSecretKey,
    userId: created.id,
    allowedRoles: ["user"],
    defaultRole: "user",
    expiresInSec: DEFAULT_JWT_TTL_SEC,
  });
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "set-cookie": buildTokenCookieHeader(jwt, DEFAULT_JWT_TTL_SEC, config.isProduction),
  });
  return new Response(
    JSON.stringify({
      user: {
        id: created.id,
        email: created.email,
        name: created.display_name,
        displayName: created.display_name,
        emailVerified: false,
        roles: ["user"],
      },
    }),
    { status: 201, headers },
  );
}

function registerErrorResponse(err: unknown): Response {
  const isDup = err instanceof Error && err.message.toLowerCase().includes("unique");
  return jsonError(
    isDup ? 409 : 502,
    isDup ? "email_exists" : "register_failed",
    isDup ? "An account with this email already exists." : "Could not create account.",
  );
}

async function handleRegister(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  hasher: PasswordHasher,
): Promise<Response> {
  const body = await readJsonBody(c, registerSchema);
  if (body instanceof Response) return body;
  const email = body.email.toLowerCase();
  const displayName = body.displayName ?? body.name ?? email.split("@")[0] ?? "Creator";
  const passwordHash = await hasher.hash(body.password);
  try {
    const data = await hasura.adminGraphql<{
      insert_auth_users_one: {
        id: string;
        email: string;
        display_name: string;
        default_role: string;
      };
    }>(INSERT_USER_MUTATION, {
      object: {
        email,
        display_name: displayName,
        password_hash: passwordHash,
        ...(body.phoneNumber !== undefined ? { phone_number: body.phoneNumber } : {}),
        default_role: "user",
        locale: "ar",
        user_roles: { data: [{ role: "user" }] },
      },
    });
    return await createRegisterResponse(config, data.insert_auth_users_one);
  } catch (err) {
    return registerErrorResponse(err);
  }
}

async function handleGetSession(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
): Promise<Response> {
  const identity = await resolveProdIdentity(c, config);
  if (identity === null) return jsonResponse(200, null);
  const data = await hasura.adminGraphql<{ auth_users_by_pk: HasuraAuthUserRow | null }>(
    GET_USER_BY_ID_QUERY,
    { id: identity.userId },
  );
  const row = data.auth_users_by_pk;
  if (row === null || row.disabled) return jsonResponse(200, null);
  const user = toPublicUser(row);
  return jsonResponse(200, {
    user,
    session: {
      id: identity.userId,
      userId: identity.userId,
      expiresAt: new Date(identity.exp * 1000).toISOString(),
    },
  });
}

function handleSignOut(config: HasuraProdConfig): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "set-cookie": buildClearTokenCookieHeader(config.isProduction),
  });
  return new Response(JSON.stringify({ success: true }), { status: 200, headers });
}

export function registerHasuraProdAuthRoutes(
  app: Hono,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  hasher: PasswordHasher,
): void {
  app.post("/api/auth/token", (c) => handleSignIn(c, config, hasura, hasher));
  app.post("/api/auth/sign-in/email", (c) => handleSignIn(c, config, hasura, hasher));
  app.post("/api/register", (c) => handleRegister(c, config, hasura, hasher));
  app.post("/api/auth/sign-up/email", (c) => handleRegister(c, config, hasura, hasher));
  app.post("/api/auth/logout", () => handleSignOut(config));
  app.post("/api/auth/sign-out", () => handleSignOut(config));
  app.get("/api/auth/get-session", (c) => handleGetSession(c, config, hasura));
  app.get("/api/auth/me", async (c) => {
    const identity = await resolveProdIdentity(c, config);
    if (identity === null) return jsonError(401, "unauthorized", "Authentication required.");
    const data = await hasura.adminGraphql<{ auth_users_by_pk: HasuraAuthUserRow | null }>(
      GET_USER_BY_ID_QUERY,
      { id: identity.userId },
    );
    if (data.auth_users_by_pk === null) return jsonError(404, "not_found", "User not found.");
    return jsonResponse(200, {
      user: toPublicUser(data.auth_users_by_pk, identity.mfaVerified),
    });
  });
}
