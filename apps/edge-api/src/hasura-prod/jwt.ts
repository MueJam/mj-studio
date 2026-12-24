import { readCookieStrict } from "../auth/cookies";
import {
  decodeBase64UrlStrict,
  encodeBase64Url,
  timingSafeEqualBytes,
  utf8Decode,
} from "../auth/crypto";

export const TOKEN_COOKIE_NAME = "token";
export const HASURA_CLAIMS_NS = "https://hasura.io/jwt/claims";
export const MUEJAM_CLAIMS_NS = "https://muejam.com/jwt/claims";
export const DEFAULT_JWT_TTL_SEC = 24 * 60 * 60;
export const REMEMBER_ME_JWT_TTL_SEC = 7 * 24 * 60 * 60;

const TEXT_ENCODER = new TextEncoder();

export interface VerifiedHasuraIdentity {
  readonly userId: string;
  readonly allowedRoles: readonly string[];
  readonly defaultRole: string;
  readonly token: string;
  readonly exp: number;
  readonly mfaVerified: boolean;
}

export interface SignHasuraJwtInput {
  readonly secretKey: string;
  readonly userId: string;
  readonly allowedRoles: readonly string[];
  readonly defaultRole: string;
  readonly expiresInSec: number;
  readonly nowSec?: number;
  readonly mfa?: { readonly mfa: true; readonly mfa_method: "totp"; readonly mfa_at: number };
}

function encodeUtf8Buffer(value: string): Uint8Array<ArrayBuffer> {
  const bytes = TEXT_ENCODER.encode(value);
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy;
}

async function hmacSha256(secretKey: string, input: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encodeUtf8Buffer(secretKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encodeUtf8Buffer(input));
  return new Uint8Array(sig);
}

/** Signs an exact Hasura-compatible HS256 JWT (`https://hasura.io/jwt/claims`). */
export async function signHasuraJwt(input: SignHasuraJwtInput): Promise<string> {
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const headerB64 = encodeBase64Url(encodeUtf8Buffer(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload: Record<string, unknown> = {
    [HASURA_CLAIMS_NS]: {
      "x-hasura-allowed-roles": input.allowedRoles,
      "x-hasura-default-role": input.defaultRole,
      "x-hasura-user-id": input.userId,
      ...(input.mfa !== undefined ? { "x-hasura-mfa": "true" } : {}),
    },
    ...(input.mfa !== undefined ? { [MUEJAM_CLAIMS_NS]: input.mfa } : {}),
    iat: nowSec - 30,
    exp: nowSec + input.expiresInSec,
  };
  const payloadB64 = encodeBase64Url(encodeUtf8Buffer(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = await hmacSha256(input.secretKey, signingInput);
  return `${signingInput}.${encodeBase64Url(sig)}`;
}

function decodeJwtJson(b64: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(utf8Decode(decodeBase64UrlStrict(b64)));
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extractIdentity(
  payload: Record<string, unknown>,
  token: string,
  nowSec: number,
  superAdminUserId: string | null | undefined,
): VerifiedHasuraIdentity | null {
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
  const ns = payload[HASURA_CLAIMS_NS];
  if (ns === null || typeof ns !== "object") return null;
  const claims = ns as Record<string, unknown>;
  const userId = claims["x-hasura-user-id"];
  const defaultRole = claims["x-hasura-default-role"];
  const allowedRoles = claims["x-hasura-allowed-roles"];
  if (typeof userId !== "string" || userId.length === 0 || typeof defaultRole !== "string") {
    return null;
  }
  if (!Array.isArray(allowedRoles)) return null;
  const muejam = payload[MUEJAM_CLAIMS_NS] as Record<string, unknown> | undefined;
  const mfaVerified =
    muejam?.mfa === true && muejam?.mfa_method === "totp" && typeof muejam?.mfa_at === "number";
  if (superAdminUserId && userId === superAdminUserId && !mfaVerified) return null;
  return {
    userId,
    defaultRole,
    allowedRoles: allowedRoles.filter((r): r is string => typeof r === "string"),
    token,
    exp: payload.exp,
    mfaVerified,
  };
}

/** Verifies signature, `alg: HS256`, `exp`, and Hasura claims in constant time. */
export async function verifyHasuraJwt(
  token: string,
  secretKey: string,
  options: { readonly nowSec?: number; readonly superAdminUserId?: string | null } = {},
): Promise<VerifiedHasuraIdentity | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;
  let providedSig: Uint8Array;
  try {
    providedSig = decodeBase64UrlStrict(sigB64);
  } catch {
    return null;
  }
  const expectedSig = await hmacSha256(secretKey, `${headerB64}.${payloadB64}`);
  if (!timingSafeEqualBytes(providedSig, expectedSig)) return null;
  const header = decodeJwtJson(headerB64);
  const payload = decodeJwtJson(payloadB64);
  if (header?.alg !== "HS256" || payload === null) return null;
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  return extractIdentity(payload, token, nowSec, options.superAdminUserId);
}

/** Extracts bearer JWT from `token` HttpOnly cookie or `Authorization: Bearer <jwt>`. */
export function extractTokenFromHeaders(headers: Headers): string | null {
  const cookieHeader = headers.get("cookie") ?? undefined;
  if (cookieHeader !== undefined) {
    const parsed = readCookieStrict(cookieHeader, TOKEN_COOKIE_NAME);
    if (parsed.status === "ok" && parsed.value.length > 0) return parsed.value;
  }
  const authHeader = headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    return bearer.length > 0 ? bearer : null;
  }
  return null;
}

export function buildTokenCookieHeader(token: string, maxAgeSec: number, secure: boolean): string {
  const attrs = [
    `${TOKEN_COOKIE_NAME}=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearTokenCookieHeader(secure: boolean): string {
  const attrs = [
    `${TOKEN_COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}
