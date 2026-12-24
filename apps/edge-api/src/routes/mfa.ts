import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { type AesGcmVault, createAesGcmVault, randomBytes, utf8Decode } from "../auth/crypto";
import { buildOtpAuthUri, encodeBase32, TOTP_SECRET_BYTES, verifyTotpCode } from "../auth/totp";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import type { EdgeEnv } from "../middleware/types";
import { checkBetterAuthCsrf } from "./auth-compat";

export const DEFAULT_MFA_ISSUER = "Muejam Studio";

const verifyMfaSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/),
  })
  .strict();

export interface MfaUserRecord {
  readonly userId: string;
  readonly email: string;
  readonly mfaSecretEnc: string | null;
  readonly mfaEnabled: boolean;
  readonly lastUsedStep?: number | null;
}

export interface IMfaRepository {
  getMfaState(userId: string): Promise<MfaUserRecord | null>;
  savePendingSecret(userId: string, mfaSecretEnc: string): Promise<boolean>;
  markMfaEnabled(userId: string, verifiedStep: number): Promise<boolean>;
}

export interface MfaHandlerDeps {
  readonly repo: IMfaRepository;
  readonly encryptionKey: Uint8Array;
  readonly appOrigin?: string;
  readonly issuer?: string;
  readonly nowFn?: () => number;
  readonly secretGenerator?: () => Uint8Array;
  readonly resolveSession?: (headers: Headers) => Promise<{ sub: string; sid: string } | null>;
  readonly onMfaVerified?: (userId: string, sessionId: string) => void | Promise<void>;
}

interface ResolvedMfaSession {
  readonly userId: string;
  readonly sessionId: string;
}

function buildMfaAad(userId: string): string {
  return `mfa:totp:v1:${userId.toLowerCase()}`;
}

async function resolveMfaSession(
  c: Context<EdgeEnv>,
  deps: MfaHandlerDeps,
): Promise<ResolvedMfaSession | null> {
  const auth = c.get("auth") as { sub?: string; sid?: string } | undefined;
  if (auth !== undefined && typeof auth.sub === "string" && isUuid(auth.sub)) {
    return { userId: auth.sub, sessionId: typeof auth.sid === "string" ? auth.sid : "" };
  }
  if (deps.resolveSession === undefined) return null;
  const session = await deps.resolveSession(c.req.raw.headers);
  if (session === null || !isUuid(session.sub)) return null;
  return { userId: session.sub, sessionId: session.sid };
}

function parseVerifyBody(c: Context<EdgeEnv>): { readonly code: string } | Response {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = verifyMfaSchema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Expected a 6-digit TOTP code.");
}

function validateEnrollBody(c: Context<EdgeEnv>): Response | null {
  const bytes = c.get("validatedJsonBytes") as Uint8Array | undefined;
  if (bytes === undefined || bytes.byteLength === 0) return null;
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected empty or application/json body.");
  }
  try {
    const parsed = JSON.parse(utf8Decode(bytes)) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonError(400, "invalid_request", "Expected a JSON object body.");
    }
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  return null;
}

async function handleMfaEnroll(
  c: Context<EdgeEnv>,
  deps: MfaHandlerDeps,
  vaultPromise: Promise<AesGcmVault>,
): Promise<Response> {
  const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
  if (csrfRejection !== null) return csrfRejection;
  const session = await resolveMfaSession(c, deps);
  if (session === null) return jsonError(401, "unauthorized", "Authentication required.");
  const bodyError = validateEnrollBody(c);
  if (bodyError !== null) return bodyError;
  const state = await deps.repo.getMfaState(session.userId);
  if (state === null) return jsonError(404, "not_found", "User not found.");
  if (state.mfaEnabled) {
    return jsonError(409, "mfa_already_enabled", "MFA is already enabled for this account.");
  }

  const rawSecret = (deps.secretGenerator ?? (() => randomBytes(TOTP_SECRET_BYTES)))();
  if (rawSecret.byteLength !== TOTP_SECRET_BYTES) {
    return jsonError(500, "internal_error", "Invalid TOTP secret length.");
  }
  const secretBase32 = encodeBase32(rawSecret);
  const vault = await vaultPromise;
  const mfaSecretEnc = await vault.encrypt(secretBase32, buildMfaAad(session.userId));
  const saved = await deps.repo.savePendingSecret(session.userId, mfaSecretEnc);
  if (!saved) return jsonError(404, "not_found", "User not found.");

  const issuer = deps.issuer ?? DEFAULT_MFA_ISSUER;
  const otpauthUri = buildOtpAuthUri({ issuer, accountName: state.email, secretBase32 });
  return jsonResponse(200, { secretBase32, otpauthUri, issuer });
}

async function decryptMfaSecret(
  vaultPromise: Promise<AesGcmVault>,
  encryptedSecret: string,
  userId: string,
): Promise<string | null> {
  try {
    const vault = await vaultPromise;
    return await vault.decrypt(encryptedSecret, buildMfaAad(userId));
  } catch {
    return null;
  }
}

async function verifyAndActivateMfa(
  session: ResolvedMfaSession,
  code: string,
  state: MfaUserRecord,
  deps: MfaHandlerDeps,
  vaultPromise: Promise<AesGcmVault>,
): Promise<Response> {
  if (state.mfaSecretEnc === null) {
    return jsonError(400, "mfa_not_enrolled", "MFA enrollment has not been initiated.");
  }
  const secretBase32 = await decryptMfaSecret(vaultPromise, state.mfaSecretEnc, session.userId);
  if (secretBase32 === null) {
    return jsonError(401, "invalid_mfa_code", "Invalid TOTP verification code.");
  }
  const verification = await verifyTotpCode({
    secret: secretBase32,
    code,
    timestampMs: (deps.nowFn ?? Date.now)(),
    lastUsedStep: state.lastUsedStep ?? null,
  });
  if (!verification.valid) {
    const errCode = verification.reason === "replayed" ? "mfa_code_replayed" : "invalid_mfa_code";
    return jsonError(401, errCode, "Invalid or replayed TOTP verification code.");
  }
  const marked = await deps.repo.markMfaEnabled(session.userId, verification.matchedStep);
  if (!marked) return jsonError(404, "not_found", "User not found.");
  await deps.onMfaVerified?.(session.userId, session.sessionId);
  return jsonResponse(200, { verified: true, mfaEnabled: true });
}

async function handleMfaVerify(
  c: Context<EdgeEnv>,
  deps: MfaHandlerDeps,
  vaultPromise: Promise<AesGcmVault>,
): Promise<Response> {
  const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
  if (csrfRejection !== null) return csrfRejection;
  const session = await resolveMfaSession(c, deps);
  if (session === null) return jsonError(401, "unauthorized", "Authentication required.");
  const body = parseVerifyBody(c);
  if (body instanceof Response) return body;
  const state = await deps.repo.getMfaState(session.userId);
  if (state === null) return jsonError(404, "not_found", "User not found.");
  return verifyAndActivateMfa(session, body.code, state, deps, vaultPromise);
}

/** Registers protected WebCrypto RFC 6238 TOTP MFA enrollment and verification routes. */
export function registerMfaRoutes(app: Hono<EdgeEnv>, deps: MfaHandlerDeps): void {
  const vaultPromise = createAesGcmVault(deps.encryptionKey);
  app.post("/api/auth/mfa/enroll", (c) => handleMfaEnroll(c, deps, vaultPromise));
  app.post("/api/auth/mfa/verify", (c) => handleMfaVerify(c, deps, vaultPromise));
}
