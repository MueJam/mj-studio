import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  startTestDevServer,
  startTestPreviewServer,
  type TestPreviewServer,
} from "./preview-server";

let server: TestPreviewServer;

function fetchPage(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${server.origin}${path}`, { redirect: "manual", ...init });
}

function nonceFromCsp(csp: string): string {
  return /'nonce-([A-Za-z0-9+/=_-]+)'/.exec(csp)?.[1] ?? "";
}

async function expectNoRawHtml(
  fetchPath: (path: string, init?: RequestInit) => Promise<Response>,
  paths: readonly string[],
  methods: readonly string[],
): Promise<void> {
  for (const path of paths) {
    for (const method of methods) {
      const response = await fetchPath(path, { method });
      expect(response.status, `${method} ${path}`).toBe(404);
      const body = await response.text();
      expect(body, `${method} ${path}`).not.toContain("studio-root");
      expect(body, `${method} ${path}`).not.toContain("app-root");
    }
  }
}

describe("Vite dual-HTML build and preview headers", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
  }, 60_000);

  afterAll(async () => {
    await server?.close();
  });

  it("builds both HTML entrypoints with no inline scripts/styles or inline handlers", async () => {
    const studioHtml = await readFile(join(server.outDir, "studio.html"), "utf8");
    const appHtml = await readFile(join(server.outDir, "app.html"), "utf8");

    expect(studioHtml).toContain('id="studio-root"');
    expect(studioHtml).toContain('data-document="studio"');
    expect(appHtml).toContain('id="app-root"');
    expect(appHtml).toContain('data-document="app"');

    for (const html of [studioHtml, appHtml]) {
      const scriptTags = [...html.matchAll(/<script\b[^>]*>/gi)];
      expect(scriptTags.length).toBeGreaterThan(0);
      for (const tag of scriptTags) {
        expect(tag[0]).toMatch(/\bsrc="\/assets\//);
      }
      expect(html).not.toMatch(/<style\b/i);
      expect(html).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html).not.toContain("unsafe-inline");
      expect(html).not.toContain("unsafe-eval");
    }
  });

  it("serves isolated studio documents with fresh nonces and strict headers on every /studio/* path", async () => {
    const first = await fetchPage("/studio/workspace?tab=media");
    expect(first.status).toBe(200);
    expect(first.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(first.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(first.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    expect(first.headers.get("x-content-type-options")).toBe("nosniff");
    const csp = first.headers.get("content-security-policy") ?? "";
    expect(csp).toContain(`script-src 'self' 'nonce-${nonceFromCsp(csp)}' 'wasm-unsafe-eval'`);
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("checkout.stripe.com");
    const firstNonce = nonceFromCsp(csp);
    expect(firstNonce).not.toBe("");
    const firstHtml = await first.text();
    expect(firstHtml).toContain('id="studio-root"');
    expect(firstHtml).toContain(`nonce="${firstNonce}"`);
    expect(firstHtml).toMatch(/<script\b(?=[^>]*\bnonce=)/i);

    const second = await fetchPage("/studio/");
    expect(second.status).toBe(200);
    const secondNonce = nonceFromCsp(second.headers.get("content-security-policy") ?? "");
    expect(secondNonce).not.toBe(firstNonce);

    const head = await fetchPage("/studio/home", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(await head.text()).toBe("");
  });

  it("serves non-isolated app documents with Stripe form-action on /auth and /billing paths", async () => {
    for (const path of ["/auth", "/auth/login", "/billing", "/billing/checkout"]) {
      const response = await fetchPage(path);
      expect(response.status, path).toBe(200);
      expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
      expect(response.headers.get("cross-origin-embedder-policy")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("private, no-cache");
      const csp = response.headers.get("content-security-policy") ?? "";
      expect(csp).toContain(`script-src 'self' 'nonce-${nonceFromCsp(csp)}'`);
      expect(csp).toContain("form-action 'self' https://checkout.stripe.com");
      expect(csp).not.toContain("wasm-unsafe-eval");
      expect(csp).not.toContain("'unsafe-inline'");
      expect(csp).not.toContain("'unsafe-eval'");
      expect(await response.text()).toContain('id="app-root"');
    }
  });

  it("serves public app-document routes, blocks raw HTML access, and passes hashed assets through", async () => {
    const directPaths = [
      "/studio.html",
      "/app.html",
      "/studio.html?raw=1",
      "/%73tudio.html",
      "/studio%2Ehtml",
      "/studio.html/",
      "/app.html/",
      "/studio%2f..%2fstudio.html",
      "/studio/%2e%2e/studio.html",
      "/@fs/C:/tmp/studio.html",
    ];
    await expectNoRawHtml(fetchPage, directPaths, ["GET", "HEAD", "POST", "PUT", "OPTIONS"]);
    await expectNoRawHtml(fetchPage, ["/studio/workspace"], ["POST", "PUT", "OPTIONS"]);
    await expectNoRawHtml(
      fetchPage,
      ["/app", "/%61pp", "/APP", "/STUDIO", "/Studio"],
      ["GET", "HEAD"],
    );

    const root = await fetchPage("/");
    expect(root.status).toBe(200);
    expect(root.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
    expect(root.headers.get("cross-origin-embedder-policy")).toBeNull();
    const rootHtml = await root.text();
    expect(rootHtml).toContain('id="app-root"');
    expect(rootHtml).toContain("Cut the dead air.");
    expect(rootHtml).toContain("https://muejam.com/");

    for (const path of [
      "/recipes",
      "/pricing",
      "/for-agencies",
      "/early-access",
      "/privacy",
      "/terms",
      "/design-system",
      "/sign-in",
      "/sign-up",
      "/forgot-password",
    ]) {
      const response = await fetchPage(path);
      expect(response.status, path).toBe(200);
      expect(response.headers.get("cross-origin-opener-policy"), path).toBe(
        "same-origin-allow-popups",
      );
      expect(response.headers.get("cross-origin-embedder-policy"), path).toBeNull();
      const csp = response.headers.get("content-security-policy") ?? "";
      expect(csp, path).toContain("form-action 'self' https://checkout.stripe.com");
      const html = await response.text();
      expect(html, path).toContain('id="app-root"');
      expect(html, path).toMatch(/<h1[\s>]/);
    }
    const notFound = await fetchPage("/404");
    expect(notFound.status).toBe(404);
    expect(await notFound.text()).toContain("cutting-room floor");
    const methodNotAllowed = await fetchPage("/405");
    expect(methodNotAllowed.status).toBe(405);
    expect(await methodNotAllowed.text()).toContain("wrong door");

    const unmatched = await fetchPage("/api/projects");
    expect(unmatched.status).toBe(404);

    const studioHtml = await readFile(join(server.outDir, "studio.html"), "utf8");
    const assetPath = /src="(\/assets\/[^"]+\.js)"/.exec(studioHtml)?.[1];
    expect(assetPath).toBeTruthy();
    const asset = await fetchPage(assetPath ?? "");
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toContain("javascript");
    expect(asset.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(asset.headers.get("cross-origin-resource-policy")).toBe("same-origin");

    const assetFiles = await readdir(join(server.outDir, "assets"));
    const studioChunk = assetFiles.find((name) => /^studio-.*\.js$/.test(name));
    const workerChunk = assetFiles.find((name) => /^media-ingest\.worker-.*\.js$/.test(name));
    expect(studioChunk).toBeTruthy();
    expect(workerChunk).toBeTruthy();
    const studioCode = await readFile(join(server.outDir, "assets", studioChunk ?? ""), "utf8");
    expect(studioCode).not.toContain("mediabunny");
    expect(studioCode.length).toBeLessThan(300_000);
  });

  it("blocks direct and encoded HTML access on the Vite dev server while serving route headers", async () => {
    const dev = await startTestDevServer();
    try {
      const devBlockedPaths = [
        "/studio.html",
        "/app.html",
        "/%73tudio.html",
        "/studio%2Ehtml",
        "/studio.html/",
        "/app.html/",
        "/studio%2f..%2fstudio.html",
      ];
      const devFetch = (path: string, init?: RequestInit) =>
        fetch(`${dev.origin}${path}`, { redirect: "manual", ...init });
      await expectNoRawHtml(devFetch, devBlockedPaths, ["GET", "HEAD", "POST", "PUT", "OPTIONS"]);
      await expectNoRawHtml(devFetch, ["/studio/dev-route"], ["POST", "PUT", "OPTIONS"]);
      await expectNoRawHtml(
        devFetch,
        ["/app", "/%61pp", "/APP", "/STUDIO", "/Studio"],
        ["GET", "HEAD"],
      );
      const studio = await fetch(`${dev.origin}/studio/dev-route`);
      expect(studio.status).toBe(200);
      expect(studio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
      expect(studio.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
      expect(studio.headers.get("cache-control")).toBe("private, no-cache");
      const csp = studio.headers.get("content-security-policy") ?? "";
      const nonce = nonceFromCsp(csp);
      expect(csp).toContain("connect-src 'self' ws: wss:");
      expect(csp).toContain(`'wasm-unsafe-eval'`);
      const body = await studio.text();
      expect(body).toContain('id="studio-root"');
      expect(body).toContain(`nonce="${nonce}"`);

      const app = await fetch(`${dev.origin}/auth/login`);
      expect(app.status).toBe(200);
      expect(app.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
      expect(app.headers.get("content-security-policy")).toContain(
        "form-action 'self' https://checkout.stripe.com",
      );
    } finally {
      await dev.close();
    }
  }, 30_000);
});
