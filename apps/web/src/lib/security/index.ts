export type Surface = "site" | "auth" | "app" | "admin" | "studio" | "asset" | "wasm";
export type CspMode = "static" | "dynamic" | "development";

export interface CspOptions {
  surface: Surface;
  mode: CspMode;
  nonce?: string;
  scriptHashes?: readonly string[];
}

export interface CspManifestPage {
  scriptHashes: string[];
}

export interface CspManifest {
  version: 1;
  buildId: string;
  pages: Record<string, CspManifestPage>;
}

const SUPPORTED_PREFIXES = ["ar", "en"] as const;
const APP_SEGMENTS = new Set([
  "projects",
  "templates",
  "tools",
  "brand-kits",
  "youtube",
  "billing",
  "checkout",
  "subscription",
  "settings",
]);
const HASH_PATTERN = /^sha256-[A-Za-z0-9+/=_-]+$/;
const NONCE_PATTERN = /^[A-Za-z0-9+/=_-]+$/;
const PAYMOB_FORM_ACTION = "form-action 'self' https://accept.paymob.com";

function stripLocalePrefix(pathname: string): string {
  for (const locale of SUPPORTED_PREFIXES) {
    if (pathname === `/${locale}`) return "/";
    if (pathname.startsWith(`/${locale}/`)) return pathname.slice(locale.length + 1);
  }
  return pathname;
}

function trimTrailingSlash(pathname: string): string {
  if (pathname.length <= 1) return pathname;
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : "/";
}

export function classifySurface(pathname: string): Surface {
  if (pathname.startsWith("/_next/static/")) return "asset";
  if (pathname.startsWith("/wasm/")) return "wasm";
  const clean = trimTrailingSlash(stripLocalePrefix(pathname));
  if (clean === "/studio" || clean.startsWith("/studio/")) return "studio";
  const isAuth =
    clean === "/sign-in" ||
    clean === "/login" ||
    clean === "/sign-up" ||
    clean === "/forgot-password" ||
    clean === "/auth" ||
    clean.startsWith("/auth/");
  if (isAuth) return "auth";
  if (clean === "/admin" || clean.startsWith("/admin/")) return "admin";
  const firstSegment = clean.split("/")[1] ?? "";
  if (APP_SEGMENTS.has(firstSegment)) return "app";
  return "site";
}

function requireNonce(nonce: unknown): string {
  if (typeof nonce !== "string" || nonce.length === 0 || !NONCE_PATTERN.test(nonce)) {
    throw new Error("CSP nonce is required and must contain valid base64 characters");
  }
  return nonce;
}

function requireHashes(hashes: unknown): string[] {
  if (!Array.isArray(hashes) || hashes.length === 0) {
    throw new Error("Static CSP requires at least one script hash");
  }
  const validated: string[] = [];
  for (const hash of hashes) {
    if (typeof hash !== "string" || !HASH_PATTERN.test(hash)) {
      throw new Error("Static CSP hash is invalid");
    }
    validated.push(hash);
  }
  return validated;
}

function scriptDirective(
  surface: Surface,
  mode: CspMode,
  nonce: string | null,
  hashes: string[],
): string {
  if (mode === "static") {
    return `script-src 'self' ${hashes.map((hash) => `'${hash}'`).join(" ")}`;
  }
  const trustedNonce = requireNonce(nonce);
  const extra: string[] = [];
  if (mode === "development") extra.push("'unsafe-eval'");
  if (surface === "studio") extra.push("'wasm-unsafe-eval'");
  const suffix = extra.length > 0 ? ` ${extra.join(" ")}` : "";
  return `script-src 'self' 'nonce-${trustedNonce}'${suffix}`;
}

function styleDirective(mode: CspMode, nonce: string | null): string {
  if (mode === "development") return "style-src 'self' 'unsafe-inline'";
  if (mode === "dynamic") return `style-src 'self' 'nonce-${requireNonce(nonce)}'`;
  return "style-src 'self'";
}

function connectDirective(mode: CspMode): string {
  return mode === "development" ? "connect-src 'self' ws: wss:" : "connect-src 'self'";
}

export function buildCsp(options: CspOptions): string {
  const { surface, mode } = options;
  const nonce = options.nonce ?? null;
  if (mode === "static" && nonce !== null) {
    throw new Error("Static CSP must not include a nonce");
  }
  if (mode !== "static") requireNonce(nonce);
  const hashes = mode === "static" ? requireHashes(options.scriptHashes) : [];
  const directives = [
    "default-src 'self'",
    scriptDirective(surface, mode, nonce, hashes),
    styleDirective(mode, nonce),
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    connectDirective(mode),
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    surface === "studio" ? "form-action 'self'" : PAYMOB_FORM_ACTION,
  ];
  return directives.join("; ");
}

export function createNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidHashList(hashes: unknown): boolean {
  if (!Array.isArray(hashes)) return false;
  for (const hash of hashes) {
    if (typeof hash !== "string" || !HASH_PATTERN.test(hash)) return false;
  }
  return true;
}

function isValidManifestPage(page: unknown): boolean {
  if (!isRecord(page)) return false;
  return isValidHashList(page.scriptHashes);
}

export function validateCspManifest(value: unknown): value is CspManifest {
  if (!isRecord(value)) return false;
  if (value.version !== 1) return false;
  if (typeof value.buildId !== "string") return false;
  if (!isRecord(value.pages)) return false;
  for (const page of Object.values(value.pages)) {
    if (!isValidManifestPage(page)) return false;
  }
  return true;
}

export function staticHashesForPath(manifest: unknown, pathname: string): string[] | null {
  if (!validateCspManifest(manifest)) return null;
  if (!Object.hasOwn(manifest.pages, pathname)) return null;
  const page = manifest.pages[pathname];
  if (!page || !Array.isArray(page.scriptHashes)) return null;
  return [...page.scriptHashes];
}

export function buildSecurityHeaders(surface: Surface, csp: string): Record<string, string> {
  if (surface === "asset") {
    return {
      "Cache-Control": "public, max-age=31536000, immutable",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    };
  }
  if (surface === "wasm") {
    return {
      "Content-Security-Policy": csp,
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "public, max-age=0, must-revalidate",
    };
  }
  if (surface === "studio") {
    return {
      "Content-Security-Policy": csp,
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-cache",
    };
  }
  const headers: Record<string, string> = {
    "Content-Security-Policy": csp,
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  if (surface !== "site") headers["Cache-Control"] = "private, no-store";
  return headers;
}
