import type { Context, Hono } from "hono";
import { isUuid } from "../auth/access-token";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import { parseByteRange } from "./audio-proxy";
import type { IMediaRepository, ProjectAssetRecord } from "./media/repository";
import type { IObjectStorageAdapter, StorageObjectResult } from "./media/wasabi-adapter";

export const DEFAULT_ASSET_PROXY_MAX_BYTES = 50 * 1024 * 1024;
const FORBIDDEN_URL_PARAMS = ["url", "src", "target", "href"] as const;

export interface AssetProxyDeps {
  readonly repo: IMediaRepository;
  readonly storage: IObjectStorageAdapter;
  readonly maxBytes?: number;
}

const PROXY_ERROR_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
} as const;

function proxyError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Readonly<Record<string, string>>,
): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { ...PROXY_ERROR_HEADERS, ...(extraHeaders ?? {}) },
  });
}

function hasForbiddenUrlQuery(c: Context<EdgeEnv>): boolean {
  for (const param of FORBIDDEN_URL_PARAMS) {
    if (c.req.query(param) !== undefined) return true;
  }
  return false;
}

function buildAssetHeaders(
  contentType: string,
  contentLength: number,
  cacheControl: string,
  extraHeaders?: Readonly<Record<string, string>>,
): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Content-Length": String(contentLength),
    "Accept-Ranges": "bytes",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Cache-Control": cacheControl,
    ...(extraHeaders ?? {}),
  };
}

async function fetchBoundedObject(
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
      return { ok: false, response: proxyError(404, "not_found", "Asset not found.") };
    }
    return { ok: true, object };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("maxBytes")) {
      return {
        ok: false,
        response: proxyError(413, "payload_too_large", "Asset exceeds proxy byte limit."),
      };
    }
    return {
      ok: false,
      response: proxyError(502, "storage_unavailable", "Object storage is unavailable."),
    };
  }
}

async function resolveOwnedAsset(
  ownerId: string,
  assetId: string,
  deps: AssetProxyDeps,
  invalidIdStatus: 400 | 404,
): Promise<
  | { readonly ok: true; readonly asset: ProjectAssetRecord; readonly maxBytes: number }
  | { readonly ok: false; readonly response: Response }
> {
  if (!isUuid(assetId)) {
    return {
      ok: false,
      response:
        invalidIdStatus === 400
          ? proxyError(400, "invalid_asset_id", "Query parameter assetId must be a valid UUID.")
          : proxyError(404, "not_found", "Asset not found."),
    };
  }
  const asset = await deps.repo.findAssetById(ownerId, assetId);
  if (asset === null) {
    return { ok: false, response: proxyError(404, "not_found", "Asset not found.") };
  }
  const maxBytes = deps.maxBytes ?? DEFAULT_ASSET_PROXY_MAX_BYTES;
  if (asset.sizeBytes > maxBytes) {
    return {
      ok: false,
      response: proxyError(413, "payload_too_large", "Asset exceeds proxy byte limit."),
    };
  }
  return { ok: true, asset, maxBytes };
}

function buildStreamResponse(
  object: StorageObjectResult,
  cacheControl: string,
  rangeHeader: string | undefined,
): Response {
  if (rangeHeader === undefined) {
    return new Response(object.body as unknown as BodyInit, {
      status: 200,
      headers: buildAssetHeaders(object.contentType, object.contentLength, cacheControl),
    });
  }
  const parsed = parseByteRange(rangeHeader, object.contentLength);
  if (!parsed.ok) {
    return proxyError(416, "range_not_satisfiable", "Requested byte range is not satisfiable.", {
      "Content-Range": `bytes */${object.contentLength}`,
    });
  }
  const slice = object.body.subarray(parsed.start, parsed.end + 1);
  return new Response(slice as unknown as BodyInit, {
    status: 206,
    headers: buildAssetHeaders(object.contentType, slice.byteLength, cacheControl, {
      "Content-Range": `bytes ${parsed.start}-${parsed.end}/${object.contentLength}`,
    }),
  });
}

async function streamOwnedAsset(
  asset: ProjectAssetRecord,
  maxBytes: number,
  storage: IObjectStorageAdapter,
  cacheControl: string,
  rangeHeader: string | undefined,
): Promise<Response> {
  const fetched = await fetchBoundedObject(storage, asset.r2Key, maxBytes);
  if (!fetched.ok) return fetched.response;
  return buildStreamResponse(fetched.object, cacheControl, rangeHeader);
}

async function handleGetProxiedAssetByParam(
  c: Context<EdgeEnv>,
  deps: AssetProxyDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const assetId = c.req.param("assetId") ?? "";
  const resolved = await resolveOwnedAsset(ownerId, assetId, deps, 404);
  if (!resolved.ok) return resolved.response;
  return streamOwnedAsset(
    resolved.asset,
    resolved.maxBytes,
    deps.storage,
    "private, no-store",
    c.req.header("range"),
  );
}

async function handleHeadOwnedAsset(
  asset: ProjectAssetRecord,
  maxBytes: number,
  storage: IObjectStorageAdapter,
): Promise<Response> {
  let head: Awaited<ReturnType<IObjectStorageAdapter["headObject"]>>;
  try {
    head = await storage.headObject(asset.r2Key);
  } catch {
    return proxyError(502, "storage_unavailable", "Object storage is unavailable.");
  }
  if (head === null) return proxyError(404, "not_found", "Asset not found.");
  if (head.contentLength > maxBytes) {
    return proxyError(413, "payload_too_large", "Asset exceeds proxy byte limit.");
  }
  return new Response(null, {
    status: 200,
    headers: buildAssetHeaders(
      head.contentType ?? "application/octet-stream",
      head.contentLength,
      "private, max-age=300",
    ),
  });
}

async function handleQueryAssetProxy(
  c: Context<EdgeEnv>,
  deps: AssetProxyDeps,
  headOnly: boolean,
): Promise<Response> {
  if (hasForbiddenUrlQuery(c)) {
    return proxyError(
      403,
      "ssrf_forbidden",
      "Arbitrary external URLs are forbidden; pass an owned assetId.",
    );
  }
  const ownerId = getOwnerId(c);
  const assetId = c.req.query("assetId") ?? "";
  const resolved = await resolveOwnedAsset(ownerId, assetId, deps, 400);
  if (!resolved.ok) return resolved.response;
  return headOnly
    ? handleHeadOwnedAsset(resolved.asset, resolved.maxBytes, deps.storage)
    : streamOwnedAsset(
        resolved.asset,
        resolved.maxBytes,
        deps.storage,
        "private, max-age=300",
        c.req.header("range"),
      );
}

/**
 * Registers `GET /api/asset-proxy/:assetId` and Studio query-param compat
 * `GET`/`HEAD /api/asset-proxy?assetId=<uuid>` backed strictly by owned Wasabi objects.
 */
export function registerAssetProxyRoutes(app: Hono<EdgeEnv>, deps: AssetProxyDeps): void {
  // Hono dispatches HEAD requests through GET handlers; check c.req.method to avoid full body reads.
  app.get("/api/asset-proxy", (c) => handleQueryAssetProxy(c, deps, c.req.method === "HEAD"));
  app.get("/api/asset-proxy/:assetId", (c) => handleGetProxiedAssetByParam(c, deps));
}
