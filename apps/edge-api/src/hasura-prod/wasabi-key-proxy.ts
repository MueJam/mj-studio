import type { Context, Hono } from "hono";
import { isUuid } from "../auth/access-token";
import { containsControlCharacter } from "../auth/crypto";
import { jsonError } from "../middleware/http-errors";
import { parseByteRange } from "../routes/audio-proxy";
import type { IObjectStorageAdapter, StorageObjectResult } from "../routes/media/wasabi-adapter";
import { resolveProdIdentity } from "./auth-routes";
import type { HasuraClient } from "./client";
import type { HasuraProdConfig } from "./config";
import { GET_PROJECT_QUERY } from "./queries";

export const DEFAULT_LEGACY_PROXY_MAX_BYTES = 50 * 1024 * 1024;
const FORBIDDEN_URL_PARAMS = ["url", "src", "target", "href"] as const;
const LEGACY_KEY_RE = /^studio-uploads\/([0-9a-f-]{36})\/([A-Za-z0-9._-]+)$/;

export interface ParsedLegacyObjectKey {
  readonly key: string;
  readonly projectId: string;
  readonly fileName: string;
}

/**
 * Strictly validates a canonical private Wasabi object key under `studio-uploads/<projectUuid>/<file>`.
 * Rejects URLs, traversal segments, backslashes, control characters, and nested arbitrary paths.
 */
export function parseLegacyStudioObjectKey(rawKey: string): ParsedLegacyObjectKey | null {
  const trimmed = rawKey.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return null;
  if (containsControlCharacter(trimmed) || trimmed.includes("\\") || trimmed.includes("..")) {
    return null;
  }
  const match = LEGACY_KEY_RE.exec(trimmed);
  if (match === null) return null;
  const projectId = match[1] ?? "";
  const fileName = match[2] ?? "";
  if (!isUuid(projectId) || fileName.length === 0 || fileName === "." || fileName === "..") {
    return null;
  }
  return { key: trimmed, projectId, fileName };
}

/**
 * Extracts a safe `studio-uploads/<projectUuid>/<file>` key from an existing Wasabi URL
 * ONLY when its origin matches the configured bucket/endpoint (never trusts arbitrary hosts).
 */
export function extractLegacyStudioObjectKey(
  rawUrl: string,
  config: { readonly endpoint: string; readonly bucket: string },
): ParsedLegacyObjectKey | null {
  let parsed: URL;
  let endpoint: URL;
  try {
    parsed = new URL(rawUrl.trim());
    endpoint = new URL(config.endpoint);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "") {
    return null;
  }
  const pathHost = endpoint.host.toLowerCase();
  const virtualHost = `${config.bucket}.${endpoint.host}`.toLowerCase();
  const host = parsed.host.toLowerCase();
  const pathname = parsed.pathname.replace(/^\/+/, "");
  if (host === pathHost) {
    const prefix = `${config.bucket}/`;
    if (!pathname.startsWith(prefix)) return null;
    return parseLegacyStudioObjectKey(pathname.slice(prefix.length));
  }
  if (host === virtualHost) {
    return parseLegacyStudioObjectKey(pathname);
  }
  return null;
}

function buildHeaders(
  contentType: string,
  contentLength: number,
  extra?: Readonly<Record<string, string>>,
): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Content-Length": String(contentLength),
    "Accept-Ranges": "bytes",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Cache-Control": "private, max-age=300",
    ...(extra ?? {}),
  };
}

function buildRangeResponse(obj: StorageObjectResult, rangeHeader: string | undefined): Response {
  if (rangeHeader === undefined) {
    return new Response(obj.body as unknown as BodyInit, {
      status: 200,
      headers: buildHeaders(obj.contentType, obj.contentLength),
    });
  }
  const range = parseByteRange(rangeHeader, obj.contentLength);
  if (!range.ok) {
    return new Response(
      JSON.stringify({
        error: { code: "range_not_satisfiable", message: "Requested byte range is invalid." },
      }),
      {
        status: 416,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Range": `bytes */${obj.contentLength}`,
          "Cross-Origin-Resource-Policy": "cross-origin",
        },
      },
    );
  }
  const slice = obj.body.subarray(range.start, range.end + 1);
  return new Response(slice as unknown as BodyInit, {
    status: 206,
    headers: buildHeaders(obj.contentType, slice.byteLength, {
      "Content-Range": `bytes ${range.start}-${range.end}/${obj.contentLength}`,
    }),
  });
}

function hasForbiddenQuery(c: Context): boolean {
  return FORBIDDEN_URL_PARAMS.some((name) => c.req.query(name) !== undefined);
}

async function fetchLegacyObjectResponse(
  storage: IObjectStorageAdapter,
  key: string,
  rangeHeader: string | undefined,
): Promise<Response> {
  try {
    const obj = await storage.getObject(key, DEFAULT_LEGACY_PROXY_MAX_BYTES);
    if (obj === null) return jsonError(404, "not_found", "Asset not found.");
    return buildRangeResponse(obj, rangeHeader);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    const isTooLarge = msg.includes("maxBytes");
    return jsonError(
      isTooLarge ? 413 : 502,
      isTooLarge ? "payload_too_large" : "storage_unavailable",
      isTooLarge ? "Asset exceeds proxy byte limit." : "Object storage is unavailable.",
    );
  }
}

async function handleLegacyKeyProxy(
  c: Context,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  storage: IObjectStorageAdapter | null,
): Promise<Response> {
  if (hasForbiddenQuery(c)) {
    return jsonError(
      403,
      "ssrf_forbidden",
      "Arbitrary URLs are forbidden; pass a validated studio-uploads object key.",
    );
  }
  const identity = await resolveProdIdentity(c, config);
  if (identity === null) return jsonError(401, "unauthorized", "Authentication required.");
  const parsed = parseLegacyStudioObjectKey(c.req.query("key") ?? "");
  if (parsed === null) {
    return jsonError(400, "invalid_object_key", "Expected key studio-uploads/<projectId>/<file>.");
  }
  const owned = await hasura.userGraphql<{ Voice_Studio_projects: readonly { id: string }[] }>(
    identity.token,
    GET_PROJECT_QUERY,
    { id: parsed.projectId, userId: identity.userId },
  );
  if (owned.Voice_Studio_projects.length === 0) {
    return jsonError(404, "not_found", "Asset not found.");
  }
  if (storage === null) {
    return jsonError(503, "storage_unavailable", "Object storage is not configured.");
  }
  return fetchLegacyObjectResponse(storage, parsed.key, c.req.header("range"));
}

/**
 * Registers `GET /api/asset-proxy/legacy-key?key=studio-uploads/<projectUuid>/<file>`.
 * Keeps `?url=`/`?src=`/`?target=`/`?href=` strictly forbidden (SSRF defense).
 */
export function registerLegacyWasabiKeyProxy(
  app: Hono,
  config: HasuraProdConfig,
  hasura: HasuraClient,
  storage: IObjectStorageAdapter | null,
): void {
  app.get("/api/asset-proxy/legacy-key", (c) => handleLegacyKeyProxy(c, config, hasura, storage));
}
