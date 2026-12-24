import { describe, expect, it } from "vitest";
import {
  buildHtmlCsp,
  buildHtmlHeaders,
  HTML_CACHE_CONTROL,
  injectNonceIntoHtml,
  resolveHtmlDocument,
} from "../../src/routes/dual-html-policy";

const NONCE = "fixed_nonce-value_123";

describe("dual-HTML route policy and CSP headers", () => {
  it("classifies studio vs app documents and rejects raw HTML filenames and malformed paths", () => {
    expect(resolveHtmlDocument("/studio")).toEqual({ document: "studio", filename: "studio.html" });
    expect(resolveHtmlDocument("/studio/projects/1")).toEqual({
      document: "studio",
      filename: "studio.html",
    });
    expect(resolveHtmlDocument("/studio/")).toEqual({
      document: "studio",
      filename: "studio.html",
    });
    expect(resolveHtmlDocument("/auth")).toEqual({ document: "app", filename: "app.html" });
    expect(resolveHtmlDocument("/auth/login")).toEqual({ document: "app", filename: "app.html" });
    expect(resolveHtmlDocument("/billing")).toEqual({ document: "app", filename: "app.html" });
    expect(resolveHtmlDocument("/billing/checkout")).toEqual({
      document: "app",
      filename: "app.html",
    });
    expect(resolveHtmlDocument("/")).toEqual({ document: "app", filename: "index.html" });
    expect(resolveHtmlDocument("/recipes")).toEqual({ document: "app", filename: "recipes.html" });
    expect(resolveHtmlDocument("/sign-in")).toEqual({ document: "app", filename: "sign-in.html" });
    expect(resolveHtmlDocument("/auth/reset-password")).toEqual({
      document: "app",
      filename: "app.html",
    });
    expect(resolveHtmlDocument("/auth/verify-email")).toEqual({
      document: "app",
      filename: "app.html",
    });
    expect(resolveHtmlDocument("/for-agencies")).toBeNull();
    expect(resolveHtmlDocument("/early-access")).toBeNull();
    expect(resolveHtmlDocument("/design-system")).toBeNull();
    expect(resolveHtmlDocument("/404")).toEqual({ document: "app", filename: "404.html" });
    expect(resolveHtmlDocument("/r/founder-explainer")).toEqual({
      document: "app",
      filename: "app.html",
    });

    for (const rejected of [
      "/studio.html",
      "/app.html",
      "/studiox",
      "/authx",
      "/billingx",
      "/studio%2fhome",
      "/studio/%2e%2e/auth",
      "//studio/home",
      "/studio\\home",
      "/studio/\u0000",
      "/api/projects",
      "/other",
      "",
    ]) {
      expect(resolveHtmlDocument(rejected), rejected).toBeNull();
    }
  });

  it("emits strict studio COOP/COEP, wasm-unsafe-eval, worker-src, nonce CSP, and no-cache", () => {
    const headers = buildHtmlHeaders("studio", NONCE);
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["cross-origin-embedder-policy"]).toBe("require-corp");
    expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(headers["cache-control"]).toBe(HTML_CACHE_CONTROL);
    expect(headers["cache-control"]).toBe("private, no-cache");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["content-security-policy"]).toBe(
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${NONCE}' 'wasm-unsafe-eval'`,
        `style-src 'self' 'nonce-${NONCE}'`,
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ].join("; "),
    );
    expect(headers["content-security-policy"]).not.toContain("'unsafe-inline'");
    expect(headers["content-security-policy"]).not.toContain("'unsafe-eval'");
    expect(headers["content-security-policy"]).not.toContain("accept.paymob.com");
  });

  it("emits non-isolated app COOP allow-popups, no COEP, no wasm-unsafe-eval, and Paymob form-action", () => {
    const headers = buildHtmlHeaders("app", NONCE);
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
    expect(headers["cross-origin-embedder-policy"]).toBeUndefined();
    expect(headers["cache-control"]).toBe("private, no-cache");
    expect(headers["content-security-policy"]).toBe(
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${NONCE}'`,
        `style-src 'self' 'nonce-${NONCE}'`,
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "form-action 'self' https://accept.paymob.com",
      ].join("; "),
    );
    expect(headers["content-security-policy"]).not.toContain("wasm-unsafe-eval");
    expect(headers["content-security-policy"]).not.toContain("'unsafe-inline'");
    expect(headers["content-security-policy"]).not.toContain("'unsafe-eval'");
  });

  it("relaxes only style-src in Vite dev so runtime-injected dev styles load without nonce", () => {
    const csp = buildHtmlCsp("studio", NONCE, { dev: true });
    expect(csp).toContain(`script-src 'self' 'nonce-${NONCE}' 'wasm-unsafe-eval'`);
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain(`style-src 'self' 'nonce-${NONCE}'`);
    expect(csp).toContain("connect-src 'self' ws: wss:");
    const built = buildHtmlCsp("studio", NONCE);
    expect(built).toContain(`style-src 'self' 'nonce-${NONCE}'`);
    expect(built).not.toContain("'unsafe-inline'");
  });

  it("emits distinct CSPs per document and rejects malformed nonces", () => {
    expect(buildHtmlCsp("studio", NONCE)).not.toBe(buildHtmlCsp("app", NONCE));
    expect(() => buildHtmlHeaders("studio", "bad nonce")).toThrow();
  });

  it("injects nonce only into opening script/style tags lacking a nonce and never double-injects", () => {
    const html = [
      "<html><head>",
      '<script type="module" src="/src/routes/studio-entry.tsx"></script>',
      '<script nonce="existing">keep()</script>',
      '<script data-nonce="decoy" title="x nonce=y"></script>',
      "<style>.a{color:red}</style>",
      '<style nonce="existing-style">.b{}</style>',
      "</head><body><script>inlineHook()</script></body></html>",
    ].join("");
    const injected = injectNonceIntoHtml(html, NONCE);
    expect(injected).toContain(
      `<script type="module" src="/src/routes/studio-entry.tsx" nonce="${NONCE}">`,
    );
    expect(injected).toContain(`<style nonce="${NONCE}">`);
    expect(injected).toContain(`<script nonce="${NONCE}">inlineHook()`);
    expect(injected).toContain('<script nonce="existing">keep()');
    expect(injected).toContain(`<script data-nonce="decoy" title="x nonce=y" nonce="${NONCE}">`);
    expect(injected).toContain('<style nonce="existing-style">');
    expect(injected).not.toContain(`nonce="${NONCE}" nonce=`);
    expect(injectNonceIntoHtml(injected, NONCE)).toBe(injected);
    expect(injected.match(new RegExp(`nonce="${NONCE}"`, "g"))).toHaveLength(4);
  });
});
