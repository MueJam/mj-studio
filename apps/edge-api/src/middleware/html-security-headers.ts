import type { Context, MiddlewareHandler } from "hono";
import { randomBase64Url } from "../auth/crypto";
import { jsonError } from "./http-errors";
import { type EdgeEnv, getCanonicalPath } from "./types";

export const HTML_CACHE_CONTROL = "private, no-cache";
export const HTML_NONCE_BYTES = 16;
const NONCE_PATTERN = /^[A-Za-z0-9+/=_-]+$/;

export type HtmlFallback = "studio" | "app";

export interface HtmlSecurityHeadersOptions {
  readonly generateNonce?: () => string;
}

const PUBLIC_APP_ROUTES = new Set([
  "/",
  "/recipes",
  "/pricing",
  "/for-agencies",
  "/early-access",
  "/privacy",
  "/terms",
  "/design-system",
  "/404",
  "/405",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/projects",
  "/brand-kits",
]);

export function resolveHtmlFallback(pathname: string): HtmlFallback | null {
  if (pathname === "/studio" || pathname.startsWith("/studio/")) return "studio";
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (
    normalized === "/auth" ||
    normalized.startsWith("/auth/") ||
    normalized === "/billing" ||
    normalized.startsWith("/billing/") ||
    normalized === "/projects" ||
    normalized.startsWith("/projects/") ||
    normalized === "/brand-kits" ||
    normalized.startsWith("/brand-kits/") ||
    PUBLIC_APP_ROUTES.has(normalized) ||
    normalized.startsWith("/r/")
  ) {
    return "app";
  }
  return null;
}

export function createHtmlSecurityHeaders(
  options: HtmlSecurityHeadersOptions = {},
): MiddlewareHandler<EdgeEnv> {
  const generateNonce = options.generateNonce ?? (() => randomBase64Url(HTML_NONCE_BYTES));
  return async (c, next) => {
    const pathname = getCanonicalPath(c);
    if (pathname === null) return jsonError(400, "invalid_path", "Request path is invalid.");
    const fallback = resolveHtmlFallback(pathname);
    if (fallback === null) {
      if (pathname.startsWith("/assets/")) {
        c.header("Cross-Origin-Embedder-Policy", "require-corp");
        c.header("Cross-Origin-Resource-Policy", "same-origin");
      }
      await next();
      return undefined;
    }
    const nonce = generateNonce();
    if (!NONCE_PATTERN.test(nonce)) {
      throw new Error("Generated CSP nonce is invalid.");
    }
    c.set("cspNonce", nonce);
    applyHtmlHeaders(c, fallback, nonce);
    await next();
    return undefined;
  };
}

function applyHtmlHeaders(c: Context<EdgeEnv>, fallback: HtmlFallback, nonce: string): void {
  c.header("Content-Security-Policy", buildCsp(nonce, fallback));
  c.header("Cache-Control", HTML_CACHE_CONTROL);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  if (fallback === "studio") {
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    c.header("Cross-Origin-Embedder-Policy", "require-corp");
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    return;
  }
  c.header("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
}

export function buildCsp(nonce: string, fallback: HtmlFallback = "app"): string {
  const scriptSource =
    fallback === "studio"
      ? `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`
      : `script-src 'self' 'nonce-${nonce}'`;
  return [
    "default-src 'self'",
    scriptSource,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    fallback === "studio" ? "form-action 'self'" : "form-action 'self' https://checkout.stripe.com",
  ].join("; ");
}
