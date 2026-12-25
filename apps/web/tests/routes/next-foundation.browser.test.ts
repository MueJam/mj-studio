import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ensureWorkerBuild,
  installViolationCollector,
  launchBrowser,
  nonceFromCsp,
  type RunningServer,
  readViolations,
  type StubEdgeServer,
  startNextProduction,
  startStubEdgeServer,
  stubState,
  trackPage,
} from "./next-foundation-helpers";

let server: RunningServer;
let stub: StubEdgeServer;
let browser: Browser;

async function openPage(
  path: string,
): Promise<{ page: Page; response: Awaited<ReturnType<Page["goto"]>> }> {
  const page = await browser.newPage();
  await installViolationCollector(page);
  const errors = trackPage(page);
  const response = await page.goto(`${server.origin}${path}`, { waitUntil: "load" });
  (page as Page & { __errors?: string[] }).__errors = errors.errors;
  return { page, response };
}

function pageErrors(page: Page): string[] {
  return (page as Page & { __errors?: string[] }).__errors ?? [];
}

function inlineScriptAttributes(html: string): string[] {
  return [...html.matchAll(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi)]
    .filter((match) => !/\bsrc\s*=/i.test(match[1] ?? ""))
    .map((match) => match[1] ?? "");
}

describe("T-056 production browser proof (Next start + CSP + isolation)", () => {
  beforeAll(async () => {
    await ensureWorkerBuild();
    stub = await startStubEdgeServer();
    server = await startNextProduction({ EDGE_API_ORIGIN: stub.origin });
    browser = await launchBrowser();
  }, 420_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await stub?.close();
  });

  it("redirects root by cookie/header and normalizes locale case + trailing slash", async () => {
    const rootEn = await fetch(`${server.origin}/`, {
      redirect: "manual",
      headers: { "accept-language": "en-US,en;q=0.9" },
    });
    const locationOf = (res: Response): string => {
      const raw = res.headers.get("location") ?? "";
      const parsed = new URL(raw, server.origin);
      return `${parsed.pathname}${parsed.search}`;
    };
    expect(rootEn.status).toBe(307);
    expect(locationOf(rootEn)).toBe("/en");
    expect(rootEn.headers.get("vary")).toContain("Accept-Language");
    expect(rootEn.headers.get("vary")).toContain("Cookie");
    expect(rootEn.headers.get("cache-control")).toBe("private, no-store");

    const rootAr = await fetch(`${server.origin}/`, {
      redirect: "manual",
      headers: { "accept-language": "ar-EG,ar;q=0.9" },
    });
    expect(rootAr.status).toBe(307);
    expect(locationOf(rootAr)).toBe("/ar");

    const cookieWins = await fetch(`${server.origin}/`, {
      redirect: "manual",
      headers: { cookie: "muejam_locale=ar", "accept-language": "en-US,en;q=0.9" },
    });
    expect(cookieWins.status).toBe(307);
    expect(locationOf(cookieWins)).toBe("/ar");

    const upper = await fetch(`${server.origin}/EN/projects?x=1`, { redirect: "manual" });
    expect(upper.status).toBe(308);
    expect(locationOf(upper)).toBe("/en/projects?x=1");

    const slash = await fetch(`${server.origin}/en/`, { redirect: "manual" });
    expect(slash.status).toBe(308);
    expect(locationOf(slash)).toBe("/en");
  });

  it("serves static site pages with hash CSP and hard-navigates into isolated Studio", async () => {
    const { page, response } = await openPage("/en");
    expect(response?.status()).toBe(200);
    const csp = response?.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("script-src 'self' 'sha256-");
    expect(csp).not.toContain("nonce-");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
    expect(await page.locator('html[lang="en"][dir="ltr"]').count()).toBe(1);
    expect(await page.locator('main[data-surface="site"]').count()).toBe(1);
    expect(await readViolations(page)).toEqual([]);
    expect(pageErrors(page)).toEqual([]);

    const html = await (await fetch(`${server.origin}/en`)).text();
    const assetPath = /src="(\/_next\/static\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
    expect(assetPath).not.toBe("");
    const asset = await fetch(`${server.origin}${assetPath}`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(asset.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(asset.headers.get("cross-origin-resource-policy")).toBe("same-origin");

    await page.evaluate(() => {
      (window as Window & { __hardNavMarker?: number }).__hardNavMarker = 1;
    });
    const [studioResponse] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url() === `${server.origin}/en/studio` && res.request().resourceType() === "document",
      ),
      page.getByTestId("go-studio").click(),
    ]);
    await page.waitForURL((url) => url.pathname === "/en/studio");
    expect(studioResponse.status()).toBe(200);
    expect(studioResponse.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(studioResponse.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
    expect(studioResponse.headers()["cross-origin-resource-policy"]).toBe("same-origin");
    expect(studioResponse.headers()["cache-control"]).toBe("private, no-cache");
    const studioCsp = studioResponse.headers()["content-security-policy"] ?? "";
    expect(studioCsp).toContain("'wasm-unsafe-eval'");
    expect(studioCsp).toContain("form-action 'self'");
    expect(studioCsp).not.toContain("accept.paymob.com");
    expect(nonceFromCsp(studioCsp)).not.toBe("");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe("function");
    const wasmProbe = await page.evaluate(async () => {
      const response = await fetch("/wasm/csp-probe.txt");
      return {
        status: response.status,
        cacheControl: response.headers.get("cache-control"),
        corp: response.headers.get("cross-origin-resource-policy"),
      };
    });
    expect(wasmProbe).toEqual({
      status: 200,
      cacheControl: "public, max-age=0, must-revalidate",
      corp: "same-origin",
    });
    expect(
      await page.evaluate(
        () => typeof (window as Window & { __hardNavMarker?: number }).__hardNavMarker,
      ),
    ).toBe("undefined");
    expect(await page.locator('main[data-surface="studio"]').count()).toBe(1);
    expect(await readViolations(page)).toEqual([]);
    expect(pageErrors(page)).toEqual([]);

    // Reverse hard navigation: leaving Studio must reload the site document and drop isolation.
    await page.evaluate(() => {
      (window as Window & { __hardNavMarker?: number }).__hardNavMarker = 2;
    });
    const [siteResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url() === `${server.origin}/en` && res.request().resourceType() === "document",
      ),
      page.getByTestId("go-site").click(),
    ]);
    await page.waitForURL((url) => url.pathname === "/en");
    expect(siteResponse.status()).toBe(200);
    expect(siteResponse.headers()["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
    expect(siteResponse.headers()["cross-origin-embedder-policy"]).toBeUndefined();
    expect(siteResponse.headers()["content-security-policy"]).toContain(
      "script-src 'self' 'sha256-",
    );
    expect(
      await page.evaluate(
        () => typeof (window as Window & { __hardNavMarker?: number }).__hardNavMarker,
      ),
    ).toBe("undefined");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);
    expect(await page.locator('main[data-surface="site"]').count()).toBe(1);
    await page.close();
  });

  it("uses fresh nonces for auth/app, keeps Studio isolation scoped, and forwards RSC cookies", async () => {
    const first = await fetch(`${server.origin}/en/studio`);
    const second = await fetch(`${server.origin}/en/studio`);
    const firstNonce = nonceFromCsp(first.headers.get("content-security-policy") ?? "");
    const secondNonce = nonceFromCsp(second.headers.get("content-security-policy") ?? "");
    expect(firstNonce).not.toBe("");
    expect(secondNonce).not.toBe("");
    expect(secondNonce).not.toBe(firstNonce);

    const unknownInsideStudio = await fetch(`${server.origin}/en/studio/does-not-exist`);
    expect(unknownInsideStudio.status).toBe(404);
    expect(unknownInsideStudio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(unknownInsideStudio.headers.get("cross-origin-embedder-policy")).toBe("require-corp");

    const auth = await openPage("/en/sign-in");
    expect(auth.response?.status()).toBe(200);
    const authCsp = auth.response?.headers()["content-security-policy"] ?? "";
    expect(nonceFromCsp(authCsp)).not.toBe("");
    expect(authCsp).not.toContain("sha256-");
    expect(authCsp).not.toContain("wasm-unsafe-eval");
    expect(auth.response?.headers()["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
    expect(auth.response?.headers()["cross-origin-embedder-policy"]).toBeUndefined();
    expect(auth.response?.headers()["cache-control"]).toBe("private, no-store");
    expect(await auth.page.evaluate(() => self.crossOriginIsolated)).toBe(false);
    expect(await auth.page.locator('main[data-surface="auth"]').count()).toBe(1);
    expect(await readViolations(auth.page)).toEqual([]);
    expect(pageErrors(auth.page)).toEqual([]);
    await auth.page.close();

    const context = await browser.newContext();
    await context.addCookies([{ name: "session", value: "test", url: server.origin }]);
    const appPage = await context.newPage();
    await installViolationCollector(appPage);
    const appErrors = trackPage(appPage);
    const appResponse = await appPage.goto(`${server.origin}/en/projects`, { waitUntil: "load" });
    expect(appResponse?.status()).toBe(200);
    expect(appResponse?.headers()["content-security-policy"]).toContain("'nonce-");
    expect(appResponse?.headers()["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
    expect(appResponse?.headers()["cross-origin-embedder-policy"]).toBeUndefined();
    expect(appResponse?.headers()["cache-control"]).toBe("private, no-store");
    expect(await appPage.locator('main[data-surface="app"]').count()).toBe(1);
    expect(await appPage.getByTestId("edge-viewer").textContent()).toContain("RSC Viewer");
    const meRequest = stubState.requests.find((req) => req.url.startsWith("/api/auth/me"));
    expect(meRequest?.headers.cookie).toContain("session=test");
    expect(await readViolations(appPage)).toEqual([]);
    expect(appErrors.errors).toEqual([]);
    await context.close();

    const missing = await fetch(`${server.origin}/fr/unknown`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-security-policy")).toContain("'nonce-");
  });

  it("serves strict nonce CSP on 404 and reserved-path HTML with zero violations", async () => {
    const notFoundPaths = [
      "/en/unknown",
      "/fr/unknown",
      "/en/studio/does-not-exist",
      "/sitemap.xml",
      "/favicon.ico",
      "/_global-error",
      "/wasm/missing.wasm",
      "/_next/static",
      "/_next/staticfoo",
      "/robots.txtfoo",
      "/robots.txt/x",
    ];
    for (const path of notFoundPaths) {
      const response = await fetch(`${server.origin}${path}`);
      expect(response.status, path).toBe(404);
      expect(response.headers.get("content-type") ?? "").toContain("text/html");
      const csp = response.headers.get("content-security-policy") ?? "";
      const nonce = nonceFromCsp(csp);
      expect(nonce, path).not.toBe("");
      expect(response.headers.get("cross-origin-opener-policy"), path).toBe(
        path.startsWith("/en/studio") ? "same-origin" : "same-origin-allow-popups",
      );
      const html = await response.text();
      expect(html, path).not.toMatch(/<style\b/i);
      const inlineScripts = inlineScriptAttributes(html);
      expect(inlineScripts.length, path).toBeGreaterThan(0);
      for (const attributes of inlineScripts) {
        expect(attributes, path).toContain(nonce);
      }

      const opened = await openPage(path);
      expect(opened.response?.status(), path).toBe(404);
      expect(await opened.page.locator("main").count(), path).toBe(1);
      expect(await readViolations(opened.page), path).toEqual([]);
      const unexpectedErrors = pageErrors(opened.page).filter(
        (message) => !message.includes("status of 404"),
      );
      expect(unexpectedErrors, path).toEqual([]);
      await opened.page.close();
    }
  }, 30_000);

  it("keeps static assets, Studio chunks and wasm assets inside the COEP/CORP boundary", async () => {
    const html = await (await fetch(`${server.origin}/ar`)).text();
    expect(html).toContain('lang="ar"');
    expect(html).toContain('dir="rtl"');
    const scriptPath = /src="(\/_next\/static\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
    expect(scriptPath).not.toBe("");
    const script = await fetch(`${server.origin}${scriptPath}`);
    expect(script.status).toBe(200);
    expect(script.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(script.headers.get("cross-origin-resource-policy")).toBe("same-origin");

    const studioHtml = await (await fetch(`${server.origin}/en/studio`)).text();
    const studioScripts = [...studioHtml.matchAll(/\/_next\/static\/[^"'\s]+?\.js/g)].map(
      (match) => match[0],
    );
    expect(studioScripts.length).toBeGreaterThan(0);
    for (const path of new Set(studioScripts)) {
      const chunk = await fetch(`${server.origin}${path}`);
      expect(chunk.status).toBe(200);
      expect(chunk.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(chunk.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
      expect(chunk.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    }

    const wasm = await fetch(`${server.origin}/wasm/csp-probe.txt`);
    expect(wasm.status).toBe(200);
    expect(wasm.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(wasm.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(wasm.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");

    const missingStatic = await fetch(`${server.origin}/_next/static/missing.js`);
    expect(missingStatic.status).toBe(404);
    expect(missingStatic.headers.get("content-type") ?? "").toContain("text/plain");
    expect(await missingStatic.text()).not.toContain("<script");
  });
});
