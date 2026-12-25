import { parseHttpOrigin } from "./origin";

export interface EdgeApiBinding {
  fetch(request: Request): Promise<Response>;
}

export interface EdgeProxyEnv {
  readonly EDGE_API?: unknown;
  readonly EDGE_API_ORIGIN?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isEdgeApiBinding(value: unknown): value is EdgeApiBinding {
  return isRecord(value) && typeof value.fetch === "function";
}

export function isApiRoute(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function edgeError(status: number, code: string): Response {
  return new Response(JSON.stringify({ error: { code } }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function hasExplicitOrigin(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function forwardViaOrigin(request: Request, rawOrigin: string): Promise<Response> {
  const parsed = parseHttpOrigin(rawOrigin);
  if (parsed === null) return Promise.resolve(edgeError(502, "invalid_edge_api_origin"));
  const requestUrl = new URL(request.url);
  if (parsed === requestUrl.origin) {
    // Fetching the public app origin from inside the app Worker would recurse into /api/*.
    return Promise.resolve(edgeError(502, "edge_api_origin_loop"));
  }
  const target = new URL(parsed);
  target.pathname = requestUrl.pathname;
  target.search = requestUrl.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", requestUrl.host);
  headers.set("x-forwarded-proto", requestUrl.protocol.slice(0, -1));
  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  return fetch(new Request(target, init));
}

/**
 * Routes same-origin `/api/*` traffic to the existing Hono edge worker.
 * Production uses the `EDGE_API` service binding; `EDGE_API_ORIGIN` is an explicit
 * HTTP fallback for local preview/tests and distinct internal origins.
 */
export async function routeApiRequest(
  request: Request,
  env: EdgeProxyEnv,
): Promise<Response | null> {
  const requestUrl = new URL(request.url);
  if (!isApiRoute(requestUrl.pathname)) return null;
  if (hasExplicitOrigin(env.EDGE_API_ORIGIN)) {
    return await forwardViaOrigin(request, String(env.EDGE_API_ORIGIN));
  }
  if (isEdgeApiBinding(env.EDGE_API)) {
    return await env.EDGE_API.fetch(request);
  }
  return edgeError(503, "edge_api_unconfigured");
}
