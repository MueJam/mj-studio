import type { Context, Hono } from "hono";
import { isUuid } from "../auth/access-token";
import { containsControlCharacter } from "../auth/crypto";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IMediaRepository } from "./media/repository";
import type { IObjectStorageAdapter, StorageObjectResult } from "./media/wasabi-adapter";

export const DEFAULT_AUDIO_PROXY_MAX_BYTES = 50 * 1024 * 1024;

const FORBIDDEN_URL_PARAMS = ["url", "src", "target", "href"] as const;
const UUID_PART = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TENANT_ASSET_KEY_PATTERN = new RegExp(
  `^projects/(${UUID_PART})/${UUID_PART}/assets/[0-9a-f]{64}$`,
);

export interface AudioProxyDeps {
  readonly repo: IMediaRepository;
  readonly storage: IObjectStorageAdapter;
  readonly maxBytes?: number;
}

const AUDIO_ERROR_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
} as const;

function audioError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Readonly<Record<string, string>>,
): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { ...AUDIO_ERROR_HEADERS, ...(extraHeaders ?? {}) },
  });
}

function hasForbiddenUrlParam(c: Context<EdgeEnv>): boolean {
  for (const param of FORBIDDEN_URL_PARAMS) {
    if (c.req.query(param) !== undefined) return true;
  }
  return false;
}

function validateOwnedWasabiKey(
  rawKey: string,
  ownerId: string,
):
  | { readonly ok: true; readonly key: string }
  | { readonly ok: false; readonly response: Response } {
  const key = rawKey.trim();
  if (
    key.length === 0 ||
    key.length > 512 ||
    containsControlCharacter(key) ||
    key.includes("..") ||
    key.includes("\\") ||
    key.includes("://") ||
    key.includes("%")
  ) {
    return { ok: false, response: audioError(403, "forbidden", "Storage key is invalid.") };
  }
  const match = TENANT_ASSET_KEY_PATTERN.exec(key);
  if (match === null || match[1] !== ownerId.toLowerCase()) {
    return {
      ok: false,
      response: audioError(403, "forbidden", "Storage key is not owned by the authenticated user."),
    };
  }
  return { ok: true, key };
}

async function resolveStorageKey(
  c: Context<EdgeEnv>,
  ownerId: string,
  deps: AudioProxyDeps,
  maxBytes: number,
): Promise<
  { readonly ok: true; readonly key: string } | { readonly ok: false; readonly response: Response }
> {
  const assetId = c.req.query("assetId");
  const rawKey = c.req.query("key");
  if (assetId !== undefined) {
    if (!isUuid(assetId)) {
      return {
        ok: false,
        response: audioError(
          400,
          "invalid_asset_id",
          "Query parameter assetId must be a valid UUID.",
        ),
      };
    }
    const asset = await deps.repo.findAssetById(ownerId, assetId);
    if (asset === null) {
      return { ok: false, response: audioError(404, "not_found", "Audio asset not found.") };
    }
    if (asset.sizeBytes > maxBytes) {
      return {
        ok: false,
        response: audioError(413, "payload_too_large", "Audio asset exceeds proxy byte limit."),
      };
    }
    return { ok: true, key: asset.r2Key };
  }
  if (rawKey !== undefined) {
    return validateOwnedWasabiKey(rawKey, ownerId);
  }
  return {
    ok: false,
    response: audioError(
      400,
      "invalid_request",
      "Query parameter assetId or owned key is required.",
    ),
  };
}

async function fetchBoundedAudio(
  storage: IObjectStorageAdapter,
  key: string,
  maxBytes: number,
): Promise<
  | { readonly ok: true; readonly object: StorageObjectResult }
  | { readonly ok: false; readonly response: Response }
> {
  try {
    const object = await storage.getObject(key, maxBytes);
    if (object === null) {
      return { ok: false, response: audioError(404, "not_found", "Audio asset not found.") };
    }
    return { ok: true, object };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("maxBytes")) {
      return {
        ok: false,
        response: audioError(413, "payload_too_large", "Audio asset exceeds proxy byte limit."),
      };
    }
    return {
      ok: false,
      response: audioError(502, "storage_unavailable", "Object storage is unavailable."),
    };
  }
}

export type ByteRangeResult =
  | { readonly ok: true; readonly start: number; readonly end: number }
  | { readonly ok: false };

function parseSuffixRange(endRaw: string, totalBytes: number): ByteRangeResult {
  const suffixLen = Number(endRaw);
  if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) return { ok: false };
  return { ok: true, start: Math.max(0, totalBytes - suffixLen), end: totalBytes - 1 };
}

function parseExplicitRange(startRaw: string, endRaw: string, totalBytes: number): ByteRangeResult {
  const start = Number(startRaw);
  const end = endRaw.length === 0 ? totalBytes - 1 : Math.min(Number(endRaw), totalBytes - 1);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end) {
    return { ok: false };
  }
  return { ok: true, start, end };
}

export function parseByteRange(rangeHeader: string, totalBytes: number): ByteRangeResult {
  if (totalBytes <= 0) return { ok: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (match === null) return { ok: false };
  const startRaw = match[1] ?? "";
  const endRaw = match[2] ?? "";
  if (startRaw.length === 0 && endRaw.length === 0) return { ok: false };
  return startRaw.length === 0
    ? parseSuffixRange(endRaw, totalBytes)
    : parseExplicitRange(startRaw, endRaw, totalBytes);
}

function buildAudioResponse(
  object: StorageObjectResult,
  rangeHeader: string | undefined,
): Response {
  const baseHeaders = {
    "Content-Type": object.contentType,
    "Accept-Ranges": "bytes",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Cache-Control": "private, max-age=300",
  };
  if (rangeHeader === undefined) {
    return new Response(object.body as unknown as BodyInit, {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(object.contentLength) },
    });
  }
  const parsed = parseByteRange(rangeHeader, object.contentLength);
  if (!parsed.ok) {
    return audioError(416, "range_not_satisfiable", "Requested byte range is not satisfiable.", {
      "Content-Range": `bytes */${object.contentLength}`,
    });
  }
  const slice = object.body.subarray(parsed.start, parsed.end + 1);
  return new Response(slice as unknown as BodyInit, {
    status: 206,
    headers: {
      ...baseHeaders,
      "Content-Length": String(slice.byteLength),
      "Content-Range": `bytes ${parsed.start}-${parsed.end}/${object.contentLength}`,
    },
  });
}

async function handleAudioProxy(c: Context<EdgeEnv>, deps: AudioProxyDeps): Promise<Response> {
  if (hasForbiddenUrlParam(c)) {
    return audioError(
      403,
      "ssrf_forbidden",
      "Arbitrary external URLs are forbidden; pass an owned assetId or tenant key.",
    );
  }
  const ownerId = getOwnerId(c);
  const maxBytes = deps.maxBytes ?? DEFAULT_AUDIO_PROXY_MAX_BYTES;
  const resolved = await resolveStorageKey(c, ownerId, deps, maxBytes);
  if (!resolved.ok) return resolved.response;
  const fetched = await fetchBoundedAudio(deps.storage, resolved.key, maxBytes);
  if (!fetched.ok) return fetched.response;
  return buildAudioResponse(fetched.object, c.req.header("range"));
}

/**
 * Registers SSRF-safe Studio audio proxy routes (`GET /api/audio`, `GET /api/proxy-audio`)
 * with `Range` 206 support, `CORP: cross-origin`, `nosniff`, and `<= 50 MiB` bound.
 */
export function registerAudioProxyRoutes(app: Hono<EdgeEnv>, deps: AudioProxyDeps): void {
  app.get("/api/audio", (c) => handleAudioProxy(c, deps));
  app.get("/api/proxy-audio", (c) => handleAudioProxy(c, deps));
}
