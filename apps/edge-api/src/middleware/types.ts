import type { Context } from "hono";
import type { AccessTokenClaims } from "../auth/access-token";
import { containsControlCharacter } from "../auth/crypto";

export interface EdgeContextVars {
  auth: AccessTokenClaims;
  ownerId: string;
  cspNonce: string;
  publicRecipeSlug: string;
  validatedJsonBytes: Uint8Array;
}

export type EdgeEnv = {
  Variables: EdgeContextVars;
};

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Returns the same decoded pathname Hono's router uses (`c.req.path`) after
 * rejecting ambiguous encoded separators, malformed escapes, and control chars.
 */
export function getCanonicalPath(c: Context<EdgeEnv>): string | null {
  let pathname: string;
  try {
    pathname = c.req.path;
  } catch {
    return null;
  }
  if (
    typeof pathname !== "string" ||
    pathname.length === 0 ||
    pathname.length > 4_096 ||
    !pathname.startsWith("/")
  ) {
    return null;
  }
  if (pathname.includes("\\") || pathname.includes("//") || containsControlCharacter(pathname)) {
    return null;
  }
  return hasUnsafePercentEncoding(pathname) ? null : pathname;
}

function hasUnsafePercentEncoding(pathname: string): boolean {
  for (let index = 0; index < pathname.length; index++) {
    if (pathname.charCodeAt(index) !== 0x25) continue;
    const hex = pathname.slice(index + 1, index + 3);
    if (hex.length !== 2 || !/^[0-9a-fA-F]{2}$/.test(hex)) return true;
    const code = Number.parseInt(hex, 16);
    if (code === 0x2f || code === 0x5c || code === 0x00 || code === 0x0a || code === 0x0d) {
      return true;
    }
    index += 2;
  }
  return false;
}
