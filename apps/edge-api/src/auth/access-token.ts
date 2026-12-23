import { MAX_ACCESS_TTL_SEC } from "./config";
import { decodeBase64UrlStrict, encodeBase64Url, utf8Decode, utf8Encode } from "./crypto";

const ACCESS_TOKEN_VERSION = "v1";
const MAX_CLOCK_SKEW_SEC = 60;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HMAC_SIGNATURE_BYTES = 32;

export interface AccessTokenClaims {
  readonly sub: string;
  readonly sid: string;
  readonly iatSec: number;
  readonly expSec: number;
}

export interface IssueAccessTokenParams {
  readonly sub: string;
  readonly sid: string;
  readonly signingKey: Uint8Array;
  readonly nowMs: number;
  readonly ttlSec?: number;
}

interface AccessTokenPayload {
  readonly sub: string;
  readonly sid: string;
  readonly iat: number;
  readonly exp: number;
  readonly typ: "access";
}

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export async function issueAccessToken(params: IssueAccessTokenParams): Promise<string> {
  const ttlSec = params.ttlSec ?? MAX_ACCESS_TTL_SEC;
  if (params.signingKey.length !== 32) {
    throw new Error("Access token signing key must be exactly 32 bytes.");
  }
  if (!Number.isInteger(ttlSec) || ttlSec <= 0 || ttlSec > MAX_ACCESS_TTL_SEC) {
    throw new Error(`Access token TTL must be between 1 and ${MAX_ACCESS_TTL_SEC} seconds.`);
  }
  if (!isUuid(params.sub) || !isUuid(params.sid)) {
    throw new Error("Access token subject and session id must be UUIDs.");
  }
  if (!Number.isFinite(params.nowMs) || params.nowMs < 0) {
    throw new Error("Access token clock is invalid.");
  }
  const iatSec = Math.floor(params.nowMs / 1_000);
  const payload: AccessTokenPayload = {
    sub: params.sub,
    sid: params.sid,
    iat: iatSec,
    exp: iatSec + ttlSec,
    typ: "access",
  };
  const payloadSegment = encodeBase64Url(utf8Encode(JSON.stringify(payload)));
  const signingInput = `${ACCESS_TOKEN_VERSION}.${payloadSegment}`;
  const signature = await signHmac(params.signingKey, signingInput);
  return `${signingInput}.${encodeBase64Url(signature)}`;
}

interface ParsedAccessToken {
  readonly payloadSegment: string;
  readonly payloadBytes: Uint8Array;
  readonly signatureBytes: Uint8Array;
}

export async function verifyAccessToken(
  token: string,
  signingKey: Uint8Array,
  nowMs: number,
): Promise<AccessTokenClaims | null> {
  if (signingKey.length !== 32) return null;
  const parsed = parseAccessToken(token);
  if (parsed === null) return null;
  const signatureValid = await verifyHmacSignature(
    signingKey,
    `${ACCESS_TOKEN_VERSION}.${parsed.payloadSegment}`,
    parsed.signatureBytes,
  );
  if (!signatureValid) return null;
  const payload = parsePayload(parsed.payloadBytes);
  return payload === null ? null : validateClaims(payload, nowMs);
}

function parseAccessToken(token: string): ParsedAccessToken | null {
  if (token.length === 0 || token.length > 4_096) return null;
  const segments = token.split(".");
  if (segments.length !== 3 || segments[0] !== ACCESS_TOKEN_VERSION) return null;
  const payloadSegment = segments[1] ?? "";
  try {
    const payloadBytes = decodeBase64UrlStrict(payloadSegment);
    const signatureBytes = decodeBase64UrlStrict(segments[2] ?? "");
    if (signatureBytes.length !== HMAC_SIGNATURE_BYTES) return null;
    return { payloadSegment, payloadBytes, signatureBytes };
  } catch {
    return null;
  }
}

function validateClaims(payload: AccessTokenPayload, nowMs: number): AccessTokenClaims | null {
  const nowSec = Math.floor(nowMs / 1_000);
  if (payload.iat > nowSec + MAX_CLOCK_SKEW_SEC) return null;
  if (payload.exp <= nowSec) return null;
  if (payload.exp <= payload.iat || payload.exp - payload.iat > MAX_ACCESS_TTL_SEC) return null;
  return { sub: payload.sub, sid: payload.sid, iatSec: payload.iat, expSec: payload.exp };
}

function parsePayload(bytes: Uint8Array): AccessTokenPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8Decode(bytes));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const candidate = parsed as Record<string, unknown>;
  if (
    typeof candidate.sub !== "string" ||
    typeof candidate.sid !== "string" ||
    typeof candidate.iat !== "number" ||
    typeof candidate.exp !== "number" ||
    candidate.typ !== "access" ||
    !Number.isInteger(candidate.iat) ||
    !Number.isInteger(candidate.exp) ||
    !isUuid(candidate.sub) ||
    !isUuid(candidate.sid)
  ) {
    return null;
  }
  return {
    sub: candidate.sub,
    sid: candidate.sid,
    iat: candidate.iat,
    exp: candidate.exp,
    typ: "access",
  };
}

async function signHmac(signingKey: Uint8Array, input: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    signingKey as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, utf8Encode(input) as BufferSource);
  return new Uint8Array(signature);
}

async function verifyHmacSignature(
  signingKey: Uint8Array,
  input: string,
  signature: Uint8Array,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      signingKey as BufferSource,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "HMAC",
      key,
      signature as BufferSource,
      utf8Encode(input) as BufferSource,
    );
  } catch {
    return false;
  }
}
