import type { Context, MiddlewareHandler } from "hono";
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, readCookieStrict } from "../auth/cookies";
import { jsonError } from "./http-errors";
import { type EdgeEnv, getCanonicalPath, isApiPath } from "./types";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface CsrfOriginGuardOptions {
  readonly appOrigin: string;
}

export function createCsrfOriginGuard(options: CsrfOriginGuardOptions): MiddlewareHandler<EdgeEnv> {
  return async (c, next) => {
    const rejection = checkCsrfRequest(c, options.appOrigin);
    if (rejection !== null) return rejection;
    await next();
    return undefined;
  };
}

function checkCsrfRequest(c: Context<EdgeEnv>, appOrigin: string): Response | null {
  const pathname = getCanonicalPath(c);
  if (pathname === null) return jsonError(400, "invalid_path", "Request path is invalid.");
  if (!isApiPath(pathname) || !UNSAFE_METHODS.has(c.req.method.toUpperCase())) return null;
  if (!hasCookieAuth(c.req.header("cookie"))) return null;
  const origin = c.req.header("origin");
  if (origin !== undefined) {
    return origin === appOrigin
      ? null
      : jsonError(403, "csrf_origin_mismatch", "Cross-origin request rejected.");
  }
  const fetchSite = (c.req.header("sec-fetch-site") ?? "").trim().toLowerCase();
  if (fetchSite === "same-origin") return null;
  return jsonError(403, "csrf_origin_required", "Same-origin request metadata required.");
}

function hasCookieAuth(cookieHeader: string | undefined): boolean {
  if (cookieHeader === undefined) return false;
  return (
    readCookieStrict(cookieHeader, ACCESS_COOKIE_NAME).status !== "missing" ||
    readCookieStrict(cookieHeader, REFRESH_COOKIE_NAME).status !== "missing"
  );
}
