import { containsControlCharacter, parseAes256KeyBase64, timingSafeEqualBytes } from "./crypto";

export const MAX_ACCESS_TTL_SEC = 900;
export const DEFAULT_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
export const MAX_PROVIDER_ID_LENGTH = 32;
export const PROVIDER_ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export type EdgeConfigErrorCode =
  | "missing_env"
  | "invalid_origin"
  | "invalid_key"
  | "key_reuse"
  | "invalid_redirect";

export class EdgeConfigError extends Error {
  readonly code: EdgeConfigErrorCode;
  readonly variableName: string | null;

  constructor(code: EdgeConfigErrorCode, message: string, variableName: string | null = null) {
    super(message);
    this.name = "EdgeConfigError";
    this.code = code;
    this.variableName = variableName;
  }
}

export interface EdgeSecurityConfig {
  readonly appOrigin: string;
  readonly oauthEncKeyV1: Uint8Array;
  readonly sessionSigningKey: Uint8Array;
  readonly accessTtlSec: number;
  readonly refreshTtlMs: number;
}

export function loadEdgeSecurityConfig(
  env: Record<string, string | undefined>,
): EdgeSecurityConfig {
  const appOrigin = parseAppOrigin(readRequiredEnv(env, "APP_ORIGIN"));
  const oauthEncKeyV1 = parseKeyEnv(env, "OAUTH_ENC_KEY_V1");
  const sessionSigningKey = parseKeyEnv(env, "SESSION_SIGNING_KEY");
  if (timingSafeEqualBytes(oauthEncKeyV1, sessionSigningKey)) {
    throw new EdgeConfigError(
      "key_reuse",
      "OAUTH_ENC_KEY_V1 and SESSION_SIGNING_KEY must be independent keys.",
    );
  }
  return {
    appOrigin,
    oauthEncKeyV1,
    sessionSigningKey,
    accessTtlSec: MAX_ACCESS_TTL_SEC,
    refreshTtlMs: DEFAULT_REFRESH_TTL_MS,
  };
}

function readRequiredEnv(env: Record<string, string | undefined>, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim().length === 0) {
    throw new EdgeConfigError("missing_env", `${name} is required.`, name);
  }
  return value;
}

function parseKeyEnv(env: Record<string, string | undefined>, name: string): Uint8Array {
  const raw = readRequiredEnv(env, name);
  try {
    return parseAes256KeyBase64(raw, name);
  } catch (error) {
    const message = error instanceof Error ? error.message : `${name} is invalid.`;
    throw new EdgeConfigError("invalid_key", message, name);
  }
}

export function parseAppOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new EdgeConfigError("invalid_origin", "APP_ORIGIN must not be empty.", "APP_ORIGIN");
  }
  const url = parseOriginUrl(trimmed);
  assertAllowedOriginProtocol(url);
  assertOriginWithoutExtras(url);
  return url.origin;
}

function parseOriginUrl(trimmed: string): URL {
  try {
    return new URL(trimmed);
  } catch {
    throw new EdgeConfigError(
      "invalid_origin",
      "APP_ORIGIN must be a valid absolute URL.",
      "APP_ORIGIN",
    );
  }
}

function assertAllowedOriginProtocol(url: URL): void {
  const isHttps = url.protocol === "https:";
  const isLoopbackHttp =
    url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (isHttps || isLoopbackHttp) return;
  throw new EdgeConfigError(
    "invalid_origin",
    "APP_ORIGIN must use HTTPS (HTTP is only allowed for localhost).",
    "APP_ORIGIN",
  );
}

function assertOriginWithoutExtras(url: URL): void {
  if (url.username.length > 0 || url.password.length > 0) {
    throw new EdgeConfigError(
      "invalid_origin",
      "APP_ORIGIN must not contain credentials.",
      "APP_ORIGIN",
    );
  }
  const hasPath = url.pathname !== "/" && url.pathname !== "";
  if (hasPath || url.search.length > 0 || url.hash.length > 0) {
    throw new EdgeConfigError(
      "invalid_origin",
      "APP_ORIGIN must be an origin without path, query, or fragment.",
      "APP_ORIGIN",
    );
  }
}

export function buildAppOriginUrl(appOrigin: string, path: string): string {
  const normalizedOrigin = parseAppOrigin(appOrigin);
  if (!isSafeRelativePath(path)) {
    throw new EdgeConfigError("invalid_redirect", "Redirect path must be a safe same-origin path.");
  }
  const resolved = new URL(path, normalizedOrigin);
  if (resolved.origin !== normalizedOrigin) {
    throw new EdgeConfigError("invalid_redirect", "Redirect escaped APP_ORIGIN.");
  }
  return resolved.toString();
}

export function resolvePostAuthRedirect(appOrigin: string, requestedPath?: string): string {
  const fallback = buildAppOriginUrl(appOrigin, "/studio");
  if (requestedPath === undefined) return fallback;
  if (!isSafeRelativePath(requestedPath)) return fallback;
  try {
    const resolved = new URL(requestedPath, parseAppOrigin(appOrigin));
    return resolved.origin === parseAppOrigin(appOrigin) ? resolved.toString() : fallback;
  } catch {
    return fallback;
  }
}

export function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.length > 512) return false;
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (path.includes("\\") || containsControlCharacter(path)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return false;
  }
  if (decoded.startsWith("//") || decoded.includes("\\")) return false;
  return !containsControlCharacter(decoded);
}

export function validateProviderId(providerId: string): string {
  if (providerId.length > MAX_PROVIDER_ID_LENGTH || !PROVIDER_ID_REGEX.test(providerId)) {
    throw new EdgeConfigError("invalid_redirect", "OAuth provider identifier is invalid.");
  }
  return providerId;
}

export function buildOAuthCallbackUrl(appOrigin: string, providerId: string): string {
  const validProviderId = validateProviderId(providerId);
  return buildAppOriginUrl(appOrigin, `/api/auth/oauth/${validProviderId}/callback`);
}
