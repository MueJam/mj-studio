import type { Context, Hono } from "hono";
import { isUuid } from "../auth/access-token";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IMediaRepository } from "./media/repository";
import type { IObjectStorageAdapter, StorageObjectResult } from "./media/wasabi-adapter";

export const DEFAULT_ASSET_PROXY_MAX_BYTES = 50 * 1024 * 1024;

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

function proxyError(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: PROXY_ERROR_HEADERS,
  });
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

async function handleGetProxiedAsset(c: Context<EdgeEnv>, deps: AssetProxyDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const assetId = c.req.param("assetId") ?? "";
  if (!isUuid(assetId)) return proxyError(404, "not_found", "Asset not found.");
  const asset = await deps.repo.findAssetById(ownerId, assetId);
  if (asset === null) return proxyError(404, "not_found", "Asset not found.");
  const maxBytes = deps.maxBytes ?? DEFAULT_ASSET_PROXY_MAX_BYTES;
  if (asset.sizeBytes > maxBytes) {
    return proxyError(413, "payload_too_large", "Asset exceeds proxy byte limit.");
  }
  const fetched = await fetchBoundedObject(deps.storage, asset.r2Key, maxBytes);
  if (!fetched.ok) return fetched.response;
  const { object } = fetched;
  return new Response(object.body as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": object.contentType,
      "Content-Length": String(object.contentLength),
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "private, no-store",
    },
  });
}

/**
 * Registers `GET /api/asset-proxy/:assetId` for `COEP: require-corp` safe media reads
 * backed by private Wasabi S3 storage (`ADR-0010`).
 */
export function registerAssetProxyRoutes(app: Hono<EdgeEnv>, deps: AssetProxyDeps): void {
  app.get("/api/asset-proxy/:assetId", (c) => handleGetProxiedAsset(c, deps));
}
