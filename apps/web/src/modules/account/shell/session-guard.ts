import { forwardableEdgeHeaders, getEdgeApiBaseUrl, parseHttpOrigin } from "../../../lib/http";
import type { Locale } from "../../../lib/locale";

export interface WorkspaceViewer {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly mfaEnabled: boolean;
  readonly mfaVerified?: boolean;
  readonly roles?: readonly string[];
  readonly defaultRole?: string;
}

export type WorkspaceSessionResult =
  | { readonly status: "authenticated"; readonly viewer: WorkspaceViewer }
  | { readonly status: "unauthenticated" }
  | {
      readonly status: "unavailable";
      readonly reason: "timeout" | "network" | "http_error" | "invalid_payload" | "unconfigured";
    };

export interface RequireWorkspaceViewerOptions {
  readonly env?: Record<string, unknown>;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

interface EdgeApiBindingLike {
  fetch(request: Request): Promise<Response>;
}

const DEFAULT_TIMEOUT_MS = 3_000;
const MALFORMED_PERCENT = /%(?![0-9a-f]{2})/iu;
const ENCODED_FORBIDDEN = /%(?:2f|5c|00)/iu;
const CLOUDFLARE_CONTEXT_SYMBOL = Symbol.for("__cloudflare-context__");
const ADMIN_ROLES = new Set(["admin", "super_admin", "payment_reviewer"]);

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function runtimeEnv(): Record<string, unknown> {
  const proc = (globalThis as { process?: { env?: Record<string, unknown> } }).process?.env ?? {};
  const cf = (globalThis as Record<symbol, unknown>)[CLOUDFLARE_CONTEXT_SYMBOL];
  const cfEnv =
    typeof cf === "object" && cf !== null && typeof (cf as { env?: unknown }).env === "object"
      ? ((cf as { env: Record<string, unknown> }).env ?? {})
      : {};
  return { ...proc, ...cfEnv };
}

function isEdgeBinding(value: unknown): value is EdgeApiBindingLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { fetch?: unknown }).fetch === "function"
  );
}

const FAKE_ORIGIN = "https://muejam.invalid";

function normalizeLocaleNext(decoded: string, locale: Locale): string | null {
  if (decoded.startsWith("//") || decoded.includes("\\") || hasControlChars(decoded)) return null;
  let normalized: URL;
  try {
    normalized = new URL(decoded, FAKE_ORIGIN);
  } catch {
    return null;
  }
  if (normalized.origin !== FAKE_ORIGIN || normalized.pathname.startsWith("//")) return null;
  const safePath = normalized.pathname;
  if (safePath !== `/${locale}` && !safePath.startsWith(`/${locale}/`)) return null;
  return `${safePath}${normalized.search}${normalized.hash}`;
}

/** Validates a relative `next` URL strictly inside `/${locale}/...`; rejects open redirects. */
export function resolveSafeWorkspaceNext(
  rawNext: string | null | undefined,
  locale: Locale,
): string {
  const fallback = `/${locale}/projects`;
  if (typeof rawNext !== "string") return fallback;
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  if (
    hasControlChars(trimmed) ||
    MALFORMED_PERCENT.test(trimmed) ||
    ENCODED_FORBIDDEN.test(trimmed)
  ) {
    return fallback;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return fallback;
  }
  return normalizeLocaleNext(decoded, locale) ?? fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRoles(raw: unknown): readonly string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((r): r is string => typeof r === "string" && r.length > 0);
}

function isOptionalBool(val: unknown): boolean {
  return val === undefined || typeof val === "boolean";
}

function isOptionalNullableString(val: unknown): boolean {
  return val === undefined || val === null || typeof val === "string";
}

function hasValidCoreViewer(u: Record<string, unknown>): boolean {
  return (
    typeof u.id === "string" &&
    u.id.length > 0 &&
    typeof u.email === "string" &&
    u.email.length > 0 &&
    typeof u.displayName === "string"
  );
}

function optionalFields(u: Record<string, unknown>) {
  const roles = parseRoles(u.roles);
  const defaultRole =
    typeof u.defaultRole === "string" && u.defaultRole.length > 0 ? u.defaultRole : undefined;
  return {
    avatarUrl: typeof u.avatarUrl === "string" ? u.avatarUrl : null,
    ...(u.mfaVerified !== undefined ? { mfaVerified: u.mfaVerified as boolean } : {}),
    ...(roles !== undefined ? { roles } : {}),
    ...(defaultRole !== undefined ? { defaultRole } : {}),
  };
}

function parseWorkspaceViewer(payload: unknown): WorkspaceViewer | null {
  if (!isRecord(payload) || !isRecord(payload.user)) return null;
  const u = payload.user;
  if (!hasValidCoreViewer(u)) return null;
  if (!isOptionalBool(u.mfaEnabled) || !isOptionalBool(u.mfaVerified)) return null;
  if (!isOptionalNullableString(u.avatarUrl)) return null;
  return {
    id: u.id as string,
    email: u.email as string,
    displayName: u.displayName as string,
    mfaEnabled: u.mfaEnabled === true,
    ...optionalFields(u),
  };
}

function readExplicitEdgeOrigin(env: Record<string, unknown>): string | null | undefined {
  const raw = env.EDGE_API_ORIGIN;
  if (typeof raw !== "string" || raw.trim().length === 0) return undefined;
  return parseHttpOrigin(raw);
}

function dispatchMeRequest(
  env: Record<string, unknown>,
  cookieHeader: string,
  signal: AbortSignal,
  fetchImpl?: typeof fetch,
): Promise<Response> | null {
  const explicit = readExplicitEdgeOrigin(env);
  if (explicit === null) return null;
  const headers = new Headers({ cookie: cookieHeader });
  if (fetchImpl !== undefined) {
    const base = explicit ?? getEdgeApiBaseUrl(env);
    if (base === null) return null;
    return fetchImpl(`${base}/api/auth/me`, {
      method: "GET",
      headers,
      redirect: "manual",
      cache: "no-store",
      signal,
    });
  }
  if (explicit !== undefined) {
    return globalThis.fetch(`${explicit}/api/auth/me`, {
      method: "GET",
      headers,
      redirect: "manual",
      cache: "no-store",
      signal,
    });
  }
  if (isEdgeBinding(env.EDGE_API)) {
    return env.EDGE_API.fetch(
      new Request("https://edge.internal/api/auth/me", {
        method: "GET",
        headers,
        redirect: "manual",
        signal,
      }),
    );
  }
  const fallbackBase = getEdgeApiBaseUrl(env);
  if (fallbackBase === null) return null;
  return globalThis.fetch(`${fallbackBase}/api/auth/me`, {
    method: "GET",
    headers,
    redirect: "manual",
    cache: "no-store",
    signal,
  });
}

function mapFailureReason(err: unknown): "timeout" | "network" {
  return err instanceof Error && err.name === "AbortError" ? "timeout" : "network";
}

/**
 * Resolves the workspace session from edge-api `/api/auth/me` with `cache: "no-store"`
 * and distinguishes `401` (unauthenticated) from `5xx`/timeout/network (unavailable).
 */
export async function requireWorkspaceViewer(
  requestHeaders: Headers,
  options: RequireWorkspaceViewerOptions = {},
): Promise<WorkspaceSessionResult> {
  const forwarded = forwardableEdgeHeaders(requestHeaders);
  const cookie = forwarded.get("cookie");
  if (cookie === null || cookie.trim().length === 0) {
    return { status: "unauthenticated" };
  }
  const env = options.env ?? runtimeEnv();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const req = dispatchMeRequest(env, cookie, controller.signal, options.fetchImpl);
    if (req === null) return { status: "unavailable", reason: "unconfigured" };
    const response = await req;
    if (response.status === 401) return { status: "unauthenticated" };
    if (response.status !== 200) return { status: "unavailable", reason: "http_error" };
    const payload: unknown = await response.json().catch(() => undefined);
    const viewer = parseWorkspaceViewer(payload);
    return viewer === null
      ? { status: "unavailable", reason: "invalid_payload" }
      : { status: "authenticated", viewer };
  } catch (err) {
    return { status: "unavailable", reason: mapFailureReason(err) };
  } finally {
    clearTimeout(timer);
  }
}

export function hasAdminRole(viewer: WorkspaceViewer | null | undefined): boolean {
  if (viewer === null || viewer === undefined) return false;
  return (
    (viewer.defaultRole !== undefined && ADMIN_ROLES.has(viewer.defaultRole)) ||
    (viewer.roles?.some((role) => ADMIN_ROLES.has(role)) ?? false)
  );
}

/**
 * Fail-closed admin + MFA (AAL2) guard for `/admin` layouts.
 * Rejects non-admins even when `mfaEnabled === true`, and rejects admins lacking MFA.
 */
export function requireAdminMfaViewer(viewer: WorkspaceViewer | null | undefined): boolean {
  if (viewer === null || viewer === undefined) return false;
  if (!hasAdminRole(viewer)) return false;
  if (viewer.mfaEnabled !== true) return false;
  if (viewer.mfaVerified !== undefined && viewer.mfaVerified !== true) return false;
  return true;
}

export function buildSignInRedirectPath(locale: Locale, rawNext?: string | null): string {
  const safeNext = resolveSafeWorkspaceNext(rawNext, locale);
  return `/${locale}/sign-in?next=${encodeURIComponent(safeNext)}`;
}
