export interface EdgeViewer {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  mfaEnabled: boolean;
}

export interface FetchEdgeViewerOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type HeaderRecord = Record<string, string | string[] | undefined>;

const FORWARDABLE_HEADERS = ["cookie", "accept-language", "user-agent"] as const;
const DEFAULT_VIEWER_TIMEOUT_MS = 3000;
const MALFORMED_PERCENT = /%(?![0-9a-f]{2})/iu;
const ENCODED_FORBIDDEN = /%(?:2f|5c|00)/iu;

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isOriginLikeUrl(url: URL): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.pathname !== "/" && url.pathname !== "") return false;
  return url.search === "" && url.hash === "";
}

function runtimeEnv(): Record<string, string | undefined> {
  const scope = globalThis as typeof globalThis & {
    process?: { env?: Record<string, string | undefined> };
  };
  return scope.process?.env ?? {};
}

export function parseHttpOrigin(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.includes("?") || trimmed.includes("#")) return null;
  if (trimmed.includes("\\")) return null;
  const schemeEnd = trimmed.indexOf("://");
  const authorityAndPath = schemeEnd === -1 ? "" : trimmed.slice(schemeEnd + 3);
  if (authorityAndPath.length === 0 || authorityAndPath.startsWith("/")) return null;
  if (authorityAndPath.split("/").length > 2) return null;
  try {
    const url = new URL(trimmed);
    return isOriginLikeUrl(url) ? url.origin : null;
  } catch {
    return null;
  }
}

export function resolveDevApiOrigin(raw: string | undefined | null): string | null {
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  const origin = parseHttpOrigin(raw);
  if (origin === null) throw new Error("Invalid dev API origin");
  return origin;
}

export function getEdgeApiBaseUrl(
  env: Record<string, string | undefined> = runtimeEnv(),
): string | null {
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
  if (typeof user.displayName !== "string" || typeof user.mfaEnabled !== "boolean") return null;
  if (!isValidAvatarUrl(user.avatarUrl)) return null;
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: typeof user.avatarUrl === "string" ? user.avatarUrl : null,
    mfaEnabled: user.mfaEnabled,
  };
}

function resolveTimeoutMs(timeoutMs: number | undefined): number {
  if (typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0)
    return timeoutMs;
  return DEFAULT_VIEWER_TIMEOUT_MS;
}

export async function fetchEdgeViewer(
  requestHeaders: Headers,
  options: FetchEdgeViewerOptions = {},
): Promise<EdgeViewer | null> {
  const base = getEdgeApiBaseUrl(options.env ?? runtimeEnv());
  if (base === null) return null;
  const headers = forwardableEdgeHeaders(requestHeaders);
  const cookie = headers.get("cookie");
  if (cookie === null || cookie.trim().length === 0) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), resolveTimeoutMs(options.timeoutMs));
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = new Promise<never>((_, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => reject(new Error("Edge viewer request timed out")),
      { once: true },
    );
  });
  try {
    const response = await Promise.race([
      fetchImpl(`${base}/api/auth/me`, {
        method: "GET",
        headers,
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
      }),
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
