import { MAX_ACCESS_TTL_SEC } from "./config";

export const ACCESS_COOKIE_NAME = "__Host-muejam_access";
export const REFRESH_COOKIE_NAME = "__Secure-muejam_refresh";
export const OAUTH_STATE_COOKIE_NAME = "__Secure-muejam_oauth_state";
export const ACCESS_COOKIE_PATH = "/";
export const REFRESH_COOKIE_PATH = "/api/auth";
export const OAUTH_STATE_COOKIE_PATH = "/api/auth/oauth";
export const ACCESS_COOKIE_MAX_AGE_SEC = MAX_ACCESS_TTL_SEC;

const COOKIE_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const COOKIE_VALUE_PATTERN = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;

export type CookieReadResult =
  | { readonly status: "ok"; readonly value: string }
  | { readonly status: "missing" }
  | { readonly status: "duplicate" }
  | { readonly status: "malformed" };

export interface CookieSerializeOptions {
  readonly path: string;
  readonly maxAgeSec?: number;
  readonly httpOnly?: boolean;
  readonly secure?: boolean;
  readonly sameSite?: "Lax" | "Strict" | "None";
  readonly expiresUnixSec?: number;
}

export interface CookieHeaderSink {
  header(name: string, value: string, options?: { append?: boolean }): unknown;
}

export function readCookieStrict(header: string | undefined, name: string): CookieReadResult {
  if (header === undefined || header.trim().length === 0) return { status: "missing" };
  const matches = collectCookieMatches(header, name);
  if (matches.matchCount > 1) return { status: "duplicate" };
  if (matches.matchCount === 0) return { status: "missing" };
  if (matches.malformed || matches.value === null) return { status: "malformed" };
  return { status: "ok", value: matches.value };
}

function collectCookieMatches(
  header: string,
  name: string,
): { matchCount: number; malformed: boolean; value: string | null } {
  let matchCount = 0;
  let malformed = false;
  let value: string | null = null;
  for (const rawSegment of header.split(";")) {
    const segment = parseCookieSegment(rawSegment);
    if (segment === null || segment.name !== name) continue;
    matchCount++;
    if (!isValidCookieValue(segment.value)) {
      malformed = true;
      continue;
    }
    value = segment.value;
  }
  return { matchCount, malformed, value };
}

function parseCookieSegment(rawSegment: string): { name: string; value: string } | null {
  const segment = rawSegment.trim();
  if (segment.length === 0) return null;
  const separatorIndex = segment.indexOf("=");
  if (separatorIndex <= 0) return null;
  const name = segment.slice(0, separatorIndex).trim();
  if (name.length === 0) return null;
  return { name, value: stripQuotes(segment.slice(separatorIndex + 1).trim()) };
}

function isValidCookieValue(value: string): boolean {
  return value.length > 0 && COOKIE_VALUE_PATTERN.test(value);
}

function stripQuotes(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1);
  }
  return value;
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieSerializeOptions,
): string {
  validateCookieParts(name, value, options.path);
  const parts = [`${name}=${value}`, `Path=${options.path}`];
  appendMaxAge(parts, options.maxAgeSec);
  appendExpires(parts, options.expiresUnixSec);
  if (options.httpOnly !== false) parts.push("HttpOnly");
  if (options.secure !== false) parts.push("Secure");
  parts.push(`SameSite=${options.sameSite ?? "Lax"}`);
  return parts.join("; ");
}

function validateCookieParts(name: string, value: string, path: string): void {
  if (!COOKIE_NAME_PATTERN.test(name)) throw new Error("Invalid cookie name.");
  if (!COOKIE_VALUE_PATTERN.test(value)) throw new Error("Invalid cookie value.");
  if (!path.startsWith("/") || /[;\r\n]/.test(path)) throw new Error("Invalid cookie path.");
}

function appendMaxAge(parts: string[], maxAgeSec: number | undefined): void {
  if (maxAgeSec === undefined) return;
  const maxAge = Math.floor(maxAgeSec);
  if (!Number.isFinite(maxAge) || maxAge < 0) throw new Error("Invalid cookie Max-Age.");
  parts.push(`Max-Age=${maxAge}`);
}

function appendExpires(parts: string[], expiresUnixSec: number | undefined): void {
  if (expiresUnixSec === undefined) return;
  parts.push(`Expires=${new Date(expiresUnixSec * 1_000).toUTCString()}`);
}

export function buildAccessCookie(value: string, maxAgeSec: number, nowMs = Date.now()): string {
  const cappedMaxAgeSec = Math.min(MAX_ACCESS_TTL_SEC, Math.max(0, Math.floor(maxAgeSec)));
  const expiresUnixSec = Math.floor(nowMs / 1_000) + cappedMaxAgeSec;
  return serializeCookie(ACCESS_COOKIE_NAME, value, {
    path: ACCESS_COOKIE_PATH,
    maxAgeSec: cappedMaxAgeSec,
    expiresUnixSec,
  });
}

export function buildRefreshCookie(value: string, expiresAtMs: number, nowMs: number): string {
  const maxAgeSec = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1_000));
  return serializeCookie(REFRESH_COOKIE_NAME, value, {
    path: REFRESH_COOKIE_PATH,
    maxAgeSec,
    expiresUnixSec: Math.floor(expiresAtMs / 1_000),
  });
}

export function buildOAuthStateCookie(value: string, maxAgeSec: number): string {
  const maxAge = Math.max(0, Math.floor(maxAgeSec));
  return serializeCookie(OAUTH_STATE_COOKIE_NAME, value, {
    path: OAUTH_STATE_COOKIE_PATH,
    maxAgeSec: maxAge,
  });
}

export function buildClearCookie(name: string, path: string): string {
  return serializeCookie(name, "", {
    path,
    maxAgeSec: 0,
    expiresUnixSec: 0,
  });
}

export function appendSetCookie(sink: CookieHeaderSink, serializedCookie: string): void {
  sink.header("Set-Cookie", serializedCookie, { append: true });
}

export function clearAuthCookies(sink: CookieHeaderSink): void {
  appendSetCookie(sink, buildClearCookie(ACCESS_COOKIE_NAME, ACCESS_COOKIE_PATH));
  appendSetCookie(sink, buildClearCookie(REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH));
}

export function clearOAuthStateCookie(sink: CookieHeaderSink): void {
  appendSetCookie(sink, buildClearCookie(OAUTH_STATE_COOKIE_NAME, OAUTH_STATE_COOKIE_PATH));
}
