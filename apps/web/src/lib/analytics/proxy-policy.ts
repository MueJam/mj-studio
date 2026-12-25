import { parseHttpOrigin } from "../http/origin";

export const DEFAULT_POSTHOG_ORIGIN = "https://eu.i.posthog.com";
export const INGEST_MAX_BODY_BYTES = 65_536;
export const INGEST_TIMEOUT_MS = 5_000;

const ALLOWED_POSTHOG_ORIGINS = new Set(["https://eu.i.posthog.com", "https://us.i.posthog.com"]);

const ALLOWED_INGEST_PATHS = new Set(["capture", "e", "batch", "i/v0/e"]);
const BLOCKED_EVENT_NAMES = new Set([
  "$snapshot",
  "$autocapture",
  "$rageclick",
  "$dead_click",
  "$heatmaps_data",
]);

function isLoopbackHost(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

export function resolvePostHogOrigin(env: Record<string, string | undefined>): string | null {
  const raw = env.POSTHOG_HOST?.trim();
  const candidate = raw && raw.length > 0 ? raw : DEFAULT_POSTHOG_ORIGIN;
  const origin = parseHttpOrigin(candidate);
  if (origin === null) return null;
  if (ALLOWED_POSTHOG_ORIGINS.has(origin)) return origin;
  if (env.ALLOW_INSECURE_POSTHOG_HOST === "1" && isLoopbackHost(origin)) return origin;
  return null;
}

export function validateIngestPath(segments: readonly string[]): string | null {
  if (segments.length === 0 || segments.length > 4) return null;
  for (const seg of segments) {
    if (seg.length === 0 || seg === "." || seg === "..") return null;
    if (/[\\/%]|\0/.test(seg)) return null;
  }
  const joined = segments.join("/");
  if (!ALLOWED_INGEST_PATHS.has(joined)) return null;
  return `${joined}/`;
}

export function normalizeContentType(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  return (raw.split(";", 1)[0] ?? "").trim().toLowerCase();
}

function expectedRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("host")?.trim();
  if (host && /^[a-zA-Z0-9.\-[\]:]+$/.test(host)) {
    return `${url.protocol}//${host}`;
  }
  return url.origin;
}

export function isSameOriginIngestRequest(request: Request): boolean {
  const expectedOrigin = expectedRequestOrigin(request);
  const origin = request.headers.get("origin");
  if (origin !== null) return origin === expectedOrigin;
  const fetchSite = (request.headers.get("sec-fetch-site") ?? "").trim().toLowerCase();
  return fetchSite === "same-origin";
}

export function sanitizeIngestHeaders(headers: Headers): Headers {
  const output = new Headers({
    "content-type": "application/json",
  });
  const accept = headers.get("accept");
  if (accept !== null && accept.length > 0) output.set("accept", accept);
  return output;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function itemHasBlockedEvent(item: unknown): boolean {
  if (!isRecord(item)) return false;
  return typeof item.event === "string" && BLOCKED_EVENT_NAMES.has(item.event);
}

/** Rejects session replay, autocapture, rageclick, dead_click, and heatmap events anywhere in payload. */
export function containsBlockedReplayEvent(payload: unknown): boolean {
  if (Array.isArray(payload)) return payload.some(itemHasBlockedEvent);
  if (!isRecord(payload)) return false;
  if (itemHasBlockedEvent(payload)) return true;
  if (Array.isArray(payload.batch)) return payload.batch.some(itemHasBlockedEvent);
  return false;
}

function stripClientKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (key === "api_key" || key === "token") continue;
    copy[key] = key === "properties" && isRecord(value) ? stripClientKeys(value) : value;
  }
  return copy;
}

/** Strips client `api_key`/`token` recursively (incl. `batch[]` & `properties`) and injects server `api_key`. */
export function injectServerApiKey(payload: unknown, apiKey: string): unknown {
  if (Array.isArray(payload)) {
    return payload.map((item) =>
      isRecord(item) ? { ...stripClientKeys(item), api_key: apiKey } : item,
    );
  }
  if (!isRecord(payload)) return { api_key: apiKey };
  const cleaned = stripClientKeys(payload);
  if (Array.isArray(cleaned.batch)) {
    cleaned.batch = cleaned.batch.map((item) => (isRecord(item) ? stripClientKeys(item) : item));
  }
  return { ...cleaned, api_key: apiKey };
}
