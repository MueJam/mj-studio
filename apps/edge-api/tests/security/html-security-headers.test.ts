import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import {
  createHtmlSecurityHeaders,
  HTML_CACHE_CONTROL,
  resolveHtmlFallback,
} from "../../src/middleware/html-security-headers";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import type { EdgeEnv } from "../../src/middleware/types";
import { createTestEnv, TEST_APP_ORIGIN } from "./helpers";

describe("dual-HTML security headers (T-029 seam)", () => {
  it("classifies studio vs auth/billing fallbacks", () => {
    expect(resolveHtmlFallback("/studio")).toBe("studio");
    expect(resolveHtmlFallback("/studio/projects/1")).toBe("studio");
    expect(resolveHtmlFallback("/auth")).toBe("app");
    expect(resolveHtmlFallback("/auth/login")).toBe("app");
    expect(resolveHtmlFallback("/billing/checkout")).toBe("app");
    expect(resolveHtmlFallback("/")).toBe("app");
    expect(resolveHtmlFallback("/recipes")).toBe("app");
    expect(resolveHtmlFallback("/design-system")).toBe("app");
    expect(resolveHtmlFallback("/sign-in")).toBe("app");
    expect(resolveHtmlFallback("/r/founder-explainer")).toBe("app");
    expect(resolveHtmlFallback("/projects")).toBe("app");
    expect(resolveHtmlFallback("/projects/abc")).toBe("app");
    expect(resolveHtmlFallback("/brand-kits")).toBe("app");
    expect(resolveHtmlFallback("/brand-kits/abc")).toBe("app");
    expect(resolveHtmlFallback("/api/projects")).toBeNull();
    expect(resolveHtmlFallback("/studioevil")).toBeNull();
  });

  it("emits strict COOP/COEP split, nonce CSP, and private no-cache on HTML routes", async () => {
    const config = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({ config });
    app.get("/studio/*", (c) =>
      c.html(`<html><script nonce="${c.get("cspNonce")}"></script></html>`),
    );
    app.get("/auth/*", (c) =>
      c.html(`<html><script nonce="${c.get("cspNonce")}"></script></html>`),
    );
    app.get("/billing/*", (c) => c.html("<html></html>"));
    app.get("/other", (c) => c.text("plain"));
    app.get("/assets/*", (c) => c.body("console.log(1)"));

    const studio = await app.fetch(new Request(`${TEST_APP_ORIGIN}/studio/home`));
    expect(studio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(studio.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(studio.headers.get("cache-control")).toBe(HTML_CACHE_CONTROL);
    expect(studio.headers.get("cache-control")).toBe("private, no-cache");
    const studioCsp = studio.headers.get("content-security-policy") ?? "";
    expect(studioCsp).toContain("default-src 'self'");
    expect(studioCsp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9_-]+' 'wasm-unsafe-eval'/);
    expect(studioCsp).toContain("'wasm-unsafe-eval'");
    expect(studioCsp).toContain("worker-src 'self'");
    expect(studioCsp).not.toContain("'unsafe-inline'");
    expect(studioCsp).not.toContain("'unsafe-eval'");
    expect(studioCsp).toContain("object-src 'none'");
    expect(studioCsp).toContain("frame-ancestors 'none'");
    expect(studioCsp).toContain("form-action 'self'");
    expect(studioCsp).not.toContain("checkout.stripe.com");
    expect(studioCsp).not.toContain("accept.paymob.com");
    expect(studio.headers.get("x-content-type-options")).toBe("nosniff");
    const studioHtml = await studio.text();
    const nonceMatch = /nonce="([A-Za-z0-9_-]+)"/.exec(studioHtml);
    expect(nonceMatch?.[1]).toBeTruthy();
    expect(studioCsp).toContain(`'nonce-${nonceMatch?.[1]}'`);

    const auth = await app.fetch(new Request(`${TEST_APP_ORIGIN}/auth/login`));
    expect(auth.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
    expect(auth.headers.get("cross-origin-embedder-policy")).toBeNull();
    expect(auth.headers.get("cache-control")).toBe("private, no-cache");
    const authCsp = auth.headers.get("content-security-policy") ?? "";
    expect(authCsp).toMatch(/nonce-[A-Za-z0-9_-]+/);
    expect(authCsp).not.toContain("'unsafe-inline'");
    expect(authCsp).not.toContain("'unsafe-eval'");
    expect(authCsp).not.toContain("wasm-unsafe-eval");
    expect(authCsp).toContain("worker-src 'self'");
    expect(authCsp).toContain("form-action 'self' https://accept.paymob.com");

    const billing = await app.fetch(new Request(`${TEST_APP_ORIGIN}/billing/checkout`));
    expect(billing.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");

    const other = await app.fetch(new Request(`${TEST_APP_ORIGIN}/other`));
    expect(other.headers.get("content-security-policy")).toBeNull();
    expect(other.headers.get("cross-origin-opener-policy")).toBeNull();
    expect(other.headers.get("cross-origin-embedder-policy")).toBeNull();

    const worker = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/assets/media-ingest.worker-abc.js`),
    );
    expect(worker.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(worker.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(worker.headers.get("content-security-policy")).toBeNull();

    const studioAgain = await app.fetch(new Request(`${TEST_APP_ORIGIN}/studio/home`));
    const secondNonce = /'nonce-([A-Za-z0-9_-]+)'/.exec(
      studioAgain.headers.get("content-security-policy") ?? "",
    )?.[1];
    expect(secondNonce).toBeTruthy();
    expect(secondNonce).not.toBe(nonceMatch?.[1]);
  });

  it("supports injecting a deterministic nonce generator on a standalone Hono app", async () => {
    const app = new Hono<EdgeEnv>();
    app.use("*", createHtmlSecurityHeaders({ generateNonce: () => "fixed-nonce-value" }));
    app.get("/studio/*", (c) => c.text(c.get("cspNonce")));
    const response = await app.fetch(new Request(`${TEST_APP_ORIGIN}/studio/x`));
    expect(await response.text()).toBe("fixed-nonce-value");
    expect(response.headers.get("content-security-policy")).toContain(
      "script-src 'self' 'nonce-fixed-nonce-value'",
    );
  });
});
