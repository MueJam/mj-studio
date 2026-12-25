import { type EdgeApiBinding, isEdgeApiBinding } from "./edge-proxy";
import { parseHttpOrigin } from "./origin";

export { type EdgeApiBinding, isApiRoute, routeApiRequest } from "./edge-proxy";
export { parseHttpOrigin } from "./origin";

export interface EdgeViewer {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  mfaEnabled: boolean;
}

export interface FetchEdgeViewerOptions {
  env?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type HeaderRecord = Record<string, string | string[] | undefined>;

const FORWARDABLE_HEADERS = ["cookie", "accept-language", "user-agent"] as const;
const DEFAULT_VIEWER_TIMEOUT_MS = 3000;
const MALFORMED_PERCENT = /%(?![0-9a-f]{2})/iu;
const ENCODED_FORBIDDEN = /%(?:2f|5c|00)/iu;
const CLOUDFLARE_CONTEXT_SYMBOL = Symbol.for("__cloudflare-context__");

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function runtimeProcessEnv(): Record<string, unknown> {
  const scope = globalThis as typeof globalThis & {
    process?: { env?: Record<string, unknown> };
  };
  return scope.process?.env ?? {};
}

function cloudflareContextEnv(): Record<string, unknown> {
  const scope = globalThis as unknown as Record<symbol, unknown>;
  const context = scope[CLOUDFLARE_CONTEXT_SYMBOL];
  if (typeof context !== "object" || context === null) return {};
  const env = (context as { env?: unknown }).env;
  return typeof env === "object" && env !== null && !Array.isArray(env)
    ? (env as Record<string, unknown>)
    : {};
}

function runtimeEnv(): Record<string, unknown> {
  return { ...runtimeProcessEnv(), ...cloudflareContextEnv() };
}

export function resolveDevApiOrigin(raw: string | undefined | null): string | null {
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  const origin = parseHttpOrigin(raw);
  if (origin === null) throw new Error("Invalid dev API origin");
  return origin;
}

export function getEdgeApiBaseUrl(env: Record<string, unknown> = runtimeEnv()): string | null {
  const edge = env.EDGE_API_ORIGIN;
  if (typeof edge === "string") {
    const origin = parseHttpOrigin(edge);
    if (origin !== null) return origin;
  }
  const app = env.APP_ORIGIN;
  if (typeof app === "string") {
    const origin = parseHttpOrigin(app);
    if (origin !== null) return origin;
  }
  return null;
}

type EdgeFetchTarget =
  | { kind: "binding"; binding: EdgeApiBinding }
  | { kind: "http"; base: string; fetch: typeof fetch };

function readExplicitEdgeOrigin(env: Record<string, unknown>): string | null | undefined {
  const raw = env.EDGE_API_ORIGIN;
  if (typeof raw !== "string" || raw.trim().length === 0) return undefined;
  return parseHttpOrigin(raw);
}

function httpFetchTarget(base: string | null, fetchImpl: typeof fetch): EdgeFetchTarget | null {
  return base === null ? null : { kind: "http", base, fetch: fetchImpl };
}

function resolveEdgeFetchTarget(
  env: Record<string, unknown>,
  fetchImpl: typeof fetch | undefined,
): EdgeFetchTarget | null {
  const explicit = readExplicitEdgeOrigin(env);
  if (explicit === null) return null;
  if (fetchImpl !== undefined) {
    return httpFetchTarget(explicit ?? getEdgeApiBaseUrl(env), fetchImpl);
  }
  // In Cloudflare Workers the service binding wins over APP_ORIGIN to avoid same-origin recursion.
  if (explicit !== undefined) return httpFetchTarget(explicit, globalThis.fetch);
  if (isEdgeApiBinding(env.EDGE_API)) return { kind: "binding", binding: env.EDGE_API };
  return httpFetchTarget(getEdgeApiBaseUrl(env), globalThis.fetch);
}

function lookupRecordHeader(record: HeaderRecord, name: string): string | undefined {
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() !== name) continue;
    if (Array.isArray(value)) return value.join(", ");
    return typeof value === "string" ? value : undefined;
  }
  return undefined;
}

export function forwardableEdgeHeaders(input: Headers | HeaderRecord): Headers {
  const output = new Headers();
  const isHeaders =
    typeof (input as Headers).get === "function" && typeof (input as Headers).has === "function";
  for (const name of FORWARDABLE_HEADERS) {
    const value = isHeaders
      ? (input as Headers).get(name)
      : lookupRecordHeader(input as HeaderRecord, name);
    if (value === null || value === undefined || value.trim().length === 0) continue;
    output.set(name, value);
  }
  return output;
}

function isSafeRelativePath(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  if (value.includes("\\") || hasControlChars(value)) return false;
  return !MALFORMED_PERCENT.test(value) && !ENCODED_FORBIDDEN.test(value);
}

function decodedLooksUnsafe(value: string): boolean {
  if (value.startsWith("//") || value.includes("\\")) return true;
  return hasControlChars(value);
}

export function safeNextPath(raw: string | null | undefined, fallback = "/en/projects"): string {
  if (typeof raw !== "string" || !isSafeRelativePath(raw)) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return fallback;
  }
  return decodedLooksUnsafe(decoded) ? fallback : raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isValidAvatarUrl(value: unknown): boolean {
  return value === null || value === undefined || typeof value === "string";
}

function parseEdgeViewer(payload: unknown): EdgeViewer | null {
  if (!isRecord(payload) || !isRecord(payload.user)) return null;
  const user = payload.user;
  if (!isNonEmptyString(user.id) || !isNonEmptyString(user.email)) return null;
  if (typeof user.displayName !== "string") return null;
  if (user.mfaEnabled !== undefined && typeof user.mfaEnabled !== "boolean") return null;
  if (!isValidAvatarUrl(user.avatarUrl)) return null;
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: typeof user.avatarUrl === "string" ? user.avatarUrl : null,
    mfaEnabled: user.mfaEnabled === true,
  };
}

function resolveTimeoutMs(timeoutMs: number | undefined): number {
  if (typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0)
    return timeoutMs;
  return DEFAULT_VIEWER_TIMEOUT_MS;
}

function edgeViewerRequest(
  target: Exclude<ReturnType<typeof resolveEdgeFetchTarget>, null>,
  headers: Headers,
  signal: AbortSignal,
): Promise<Response> {
  if (target.kind === "binding") {
    return target.binding.fetch(
      new Request("https://edge.internal/api/auth/me", {
        method: "GET",
        headers,
        redirect: "manual",
        signal,
      }),
    );
  }
  return target.fetch(`${target.base}/api/auth/me`, {
    method: "GET",
    headers,
    redirect: "manual",
    cache: "no-store",
    signal,
  });
}

export async function fetchEdgeViewer(
  requestHeaders: Headers,
  options: FetchEdgeViewerOptions = {},
): Promise<EdgeViewer | null> {
  const env = options.env ?? runtimeEnv();
  const target = resolveEdgeFetchTarget(env, options.fetchImpl);
  if (target === null) return null;
  const headers = forwardableEdgeHeaders(requestHeaders);
  const cookie = headers.get("cookie");
  if (cookie === null || cookie.trim().length === 0) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), resolveTimeoutMs(options.timeoutMs));
  const timeout = new Promise<never>((_, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => reject(new Error("Edge viewer request timed out")),
      { once: true },
    );
  });
  try {
    const response = await Promise.race([
      edgeViewerRequest(target, headers, controller.signal),
      timeout,
    ]);
    if (response.status !== 200) return null;
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return null;
    }
    return parseEdgeViewer(payload);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
