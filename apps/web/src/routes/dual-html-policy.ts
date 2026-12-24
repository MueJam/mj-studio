export type HtmlDocument = "studio" | "app";

export interface HtmlDocumentResolution {
  readonly document: HtmlDocument;
  readonly filename: string;
}

const PUBLIC_ROUTE_FILES: Readonly<Record<string, string>> = {
  "/": "index.html",
  "/recipes": "recipes.html",
  "/pricing": "pricing.html",
  "/for-agencies": "for-agencies.html",
  "/early-access": "early-access.html",
  "/privacy": "privacy.html",
  "/terms": "terms.html",
  "/design-system": "design-system.html",
  "/404": "404.html",
  "/405": "405.html",
  "/sign-in": "sign-in.html",
  "/sign-up": "sign-up.html",
  "/forgot-password": "forgot-password.html",
};

export const HTML_CACHE_CONTROL = "private, no-cache";
export const HTML_NONCE_BYTES = 16;
export const APP_FORM_ACTION = "'self' https://accept.paymob.com";
export const STUDIO_FORM_ACTION = "'self'";
const NONCE_PATTERN = /^[A-Za-z0-9+/=_-]+$/;
const MAX_PATHNAME_LENGTH = 2_048;

export function resolveHtmlDocument(pathname: string): HtmlDocumentResolution | null {
  const canonical = canonicalPathname(pathname);
  if (canonical === null) return null;
  if (canonical === "/studio" || canonical.startsWith("/studio/")) {
    return { document: "studio", filename: "studio.html" };
  }
  if (
    canonical === "/auth" ||
    canonical.startsWith("/auth/") ||
    canonical === "/billing" ||
    canonical.startsWith("/billing/") ||
    canonical === "/projects" ||
    canonical.startsWith("/projects/") ||
    canonical === "/brand-kits" ||
    canonical.startsWith("/brand-kits/") ||
    canonical === "/settings" ||
    canonical.startsWith("/settings/") ||
    canonical.startsWith("/r/")
  ) {
    return { document: "app", filename: "app.html" };
  }
  const normalized = canonical.length > 1 ? canonical.replace(/\/+$/, "") : canonical;
  const publicFile = PUBLIC_ROUTE_FILES[normalized];
  if (publicFile !== undefined) {
    return { document: "app", filename: publicFile };
  }
  return null;
}

export function buildHtmlCsp(
  document: HtmlDocument,
  nonce: string,
  options: { readonly dev?: boolean } = {},
): string {
  if (!NONCE_PATTERN.test(nonce)) throw new Error("CSP nonce is invalid.");
  const scriptSource =
    document === "studio"
      ? `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`
      : `script-src 'self' 'nonce-${nonce}'`;
  const connectSource = options.dev === true ? "connect-src 'self' ws: wss:" : "connect-src 'self'";
  // Vite injects dev styles via runtime <style> tags without the document nonce. A nonce and
  // 'unsafe-inline' cannot coexist (CSP3 ignores inline when a nonce is present), so relax only
  // the style directive in dev; built preview/edge documents keep the strict nonce policy.
  const styleSource =
    options.dev === true ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`;
  return [
    "default-src 'self'",
    scriptSource,
    styleSource,
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    connectSource,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    document === "studio" ? `form-action ${STUDIO_FORM_ACTION}` : `form-action ${APP_FORM_ACTION}`,
  ].join("; ");
}

export function buildHtmlHeaders(
  document: HtmlDocument,
  nonce: string,
  options: { readonly dev?: boolean } = {},
): Record<string, string> {
  const headers: Record<string, string> = {
    "content-security-policy": buildHtmlCsp(document, nonce, options),
    "cache-control": HTML_CACHE_CONTROL,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-opener-policy":
      document === "studio" ? "same-origin" : "same-origin-allow-popups",
  };
  if (document === "studio") {
    headers["cross-origin-embedder-policy"] = "require-corp";
    headers["cross-origin-resource-policy"] = "same-origin";
  }
  return headers;
}

export function injectNonceIntoHtml(html: string, nonce: string): string {
  if (!NONCE_PATTERN.test(nonce)) throw new Error("CSP nonce is invalid.");
  return html.replace(/<(script|style)\b([^>]*)>/gi, (match, _tag: string, attributes: string) => {
    if (hasNonceAttribute(attributes)) return match;
    return `${match.slice(0, -1)} nonce="${nonce}">`;
  });
}

function hasNonceAttribute(attributes: string): boolean {
  let index = 0;
  for (let count = 0; count < 64 && index < attributes.length; count++) {
    const token = readAttributeToken(attributes, index);
    if (token.name === "nonce") return true;
    index = token.nextIndex;
  }
  return false;
}

function readAttributeToken(
  attributes: string,
  startIndex: number,
): { readonly name: string; readonly nextIndex: number } {
  let index = skipWhitespace(attributes, startIndex);
  if (attributes.charAt(index) === "/") index = skipWhitespace(attributes, index + 1);
  if (index >= attributes.length) return { name: "", nextIndex: attributes.length };
  const nameStart = index;
  while (index < attributes.length && !/[\s=/>]/.test(attributes.charAt(index))) index++;
  const name = attributes.slice(nameStart, index).toLowerCase();
  index = skipWhitespace(attributes, index);
  if (attributes.charAt(index) !== "=") return { name, nextIndex: index };
  index = skipWhitespace(attributes, index + 1);
  return { name, nextIndex: skipAttributeValue(attributes, index) };
}

function skipWhitespace(value: string, startIndex: number): number {
  let index = startIndex;
  while (index < value.length && /\s/.test(value.charAt(index))) index++;
  return index;
}

function skipAttributeValue(attributes: string, startIndex: number): number {
  const quote = attributes.charAt(startIndex);
  if (quote === '"' || quote === "'") {
    const closing = attributes.indexOf(quote, startIndex + 1);
    return closing === -1 ? attributes.length : closing + 1;
  }
  let index = startIndex;
  while (index < attributes.length && !/[\s>]/.test(attributes.charAt(index))) index++;
  return index;
}

function canonicalPathname(pathname: string): string | null {
  if (
    typeof pathname !== "string" ||
    pathname.length === 0 ||
    pathname.length > MAX_PATHNAME_LENGTH ||
    !pathname.startsWith("/") ||
    pathname.startsWith("//") ||
    pathname.includes("\\") ||
    hasControlCharacter(pathname)
  ) {
    return null;
  }
  if (hasUnsafePercentEncoding(pathname)) return null;
  let decoded: string;
  try {
    decoded = decodeURI(pathname);
  } catch {
    return null;
  }
  if (
    decoded.startsWith("//") ||
    decoded.includes("\\") ||
    hasControlCharacter(decoded) ||
    decoded.toLowerCase().endsWith(".html") ||
    decoded.split("/").some((segment) => segment === "..")
  ) {
    return null;
  }
  return decoded;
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

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
