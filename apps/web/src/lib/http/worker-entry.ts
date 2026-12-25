import openNextWorker from "../../../.open-next/worker.js";
import { type EdgeProxyEnv, routeApiRequest } from "./edge-proxy";

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../../../.open-next/worker.js";

export interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WebWorkerEnv extends EdgeProxyEnv {
  readonly ASSETS?: AssetsBinding;
  readonly [key: string]: unknown;
}

export interface WebWorkerContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const ISOLATED_ASSET_HEADERS: Readonly<Record<string, string>> = {
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

function assetHeaders(pathname: string): Record<string, string> {
  const cacheControl = pathname.startsWith("/_next/static/")
    ? "public, max-age=31536000, immutable"
    : "public, max-age=0, must-revalidate";
  return { ...ISOLATED_ASSET_HEADERS, "Cache-Control": cacheControl };
}

function isIsolatedStaticAsset(pathname: string): boolean {
  return pathname.startsWith("/_next/static/") || pathname.startsWith("/wasm/");
}

async function serveStaticAsset(request: Request, env: WebWorkerEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!isIsolatedStaticAsset(url.pathname)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (env.ASSETS === undefined) return null;
  const assetUrl = new URL(url.pathname, "https://assets.local");
  const asset = await env.ASSETS.fetch(assetUrl, {
    method: request.method,
    headers: request.headers,
    redirect: "manual",
  });
  if (asset.status === 404) {
    await asset.body?.cancel();
    return new Response("Not Found", {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
        ...ISOLATED_ASSET_HEADERS,
      },
    });
  }
  const headers = new Headers(asset.headers);
  for (const [name, value] of Object.entries(assetHeaders(url.pathname))) {
    headers.set(name, value);
  }
  return new Response(asset.body, {
    status: asset.status,
    statusText: asset.statusText,
    headers,
  });
}

const worker = {
  async fetch(request: Request, env: WebWorkerEnv, ctx: WebWorkerContext): Promise<Response> {
    const apiResponse = await routeApiRequest(request, env);
    if (apiResponse !== null) return apiResponse;
    const assetResponse = await serveStaticAsset(request, env);
    if (assetResponse !== null) return assetResponse;
    return await openNextWorker.fetch(request, env, ctx);
  },
};

export default worker;
