import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ensureWorkerBuild,
  installViolationCollector,
  launchBrowser,
  nonceFromCsp,
  type RunningServer,
  readViolations,
  type StubEdgeServer,
  startStubEdgeServer,
  startWorkerPreview,
  stubState,
  trackPage,
} from "./next-foundation-helpers";

let worker: RunningServer;
let stub: StubEdgeServer;

async function expectMethodNotAllowed(origin: string, path: string): Promise<void> {
  for (const method of ["POST", "OPTIONS"]) {
    const response = await fetch(`${origin}${path}`, { method });
    expect(response.status, `${method} ${path}`).toBe(405);
    expect(response.headers.get("content-type") ?? "", path).toContain("text/plain");
    expect(response.headers.get("allow"), path).toBe("GET, HEAD");
    expect(response.headers.get("content-security-policy"), path).toContain("default-src 'none'");
    expect(response.headers.get("cross-origin-embedder-policy"), path).toBe("require-corp");
    expect(response.headers.get("cross-origin-resource-policy"), path).toBe("same-origin");
    const body = await response.text();
    expect(body, path).toBe("Method Not Allowed");
    expect(body, path).not.toContain("<script");
  }
}

function inlineScriptAttributes(html: string): string[] {
  return [...html.matchAll(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi)]
    .filter((match) => !/\bsrc\s*=/i.test(match[1] ?? ""))
    .map((match) => match[1] ?? "");
}

function inlineScriptHashes(html: string): string[] {
  const hashes = new Set<string>();
  const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let match = pattern.exec(html);
  while (match !== null) {
    const attributes = match[1] ?? "";
    if (!/(?:^|\s)src(?:\s*=|\s|$)/i.test(attributes)) {
      hashes.add(
        `sha256-${createHash("sha256")
          .update(match[2] ?? "", "utf8")
          .digest("base64")}`,
      );
    }
    match = pattern.exec(html);
  }
  return [...hashes].sort();
}

describe("T-056 OpenNext Cloudflare worker runtime proof", () => {
  beforeAll(async () => {
    await ensureWorkerBuild();
    stub = await startStubEdgeServer();
    worker = await startWorkerPreview({
      vars: { EDGE_API_ORIGIN: stub.origin },
    });
  }, 240_000);

  afterAll(async () => {
    await worker?.close();
    await stub?.close();
  });

  it("serves static hash CSP, dynamic nonce CSP and Studio isolation through workerd", async () => {
    const staticPage = await fetch(`${worker.origin}/en`);
    expect(staticPage.status).toBe(200);
    const staticCsp = staticPage.headers.get("content-security-policy") ?? "";
    expect(staticCsp).toContain("script-src 'self' 'sha256-");
    expect(staticCsp).not.toContain("nonce-");
    expect(staticCsp).not.toContain("unsafe-inline");
    expect(staticPage.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
    const html = await staticPage.text();
    const scriptPath = /src="(\/_next\/static\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
    expect(scriptPath).not.toBe("");
    const asset = await fetch(`${worker.origin}${scriptPath}`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(asset.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(asset.headers.get("cross-origin-resource-policy")).toBe("same-origin");

    const studio = await fetch(`${worker.origin}/en/studio`);
    expect(studio.status).toBe(200);
    expect(studio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(studio.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(studio.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(studio.headers.get("cache-control")).toBe("private, no-cache");
    const studioCsp = studio.headers.get("content-security-policy") ?? "";
    expect(nonceFromCsp(studioCsp)).not.toBe("");
    expect(studioCsp).toContain("'wasm-unsafe-eval'");
    expect(studioCsp).not.toContain("accept.paymob.com");

    const auth = await fetch(`${worker.origin}/en/sign-in`);
    expect(auth.status).toBe(200);
    const authCsp = auth.headers.get("content-security-policy") ?? "";
    expect(nonceFromCsp(authCsp)).not.toBe("");
    expect(authCsp).not.toContain("wasm-unsafe-eval");
    expect(auth.headers.get("cross-origin-embedder-policy")).toBeNull();

    const root = await fetch(`${worker.origin}/`, {
      redirect: "manual",
      headers: { "accept-language": "ar-EG,ar;q=0.9" },
    });
    expect(root.status).toBe(307);
    expect(new URL(root.headers.get("location") ?? "/", worker.origin).pathname).toBe("/ar");
  });

  it("serves prerendered /en and /ar with matching build-time hashes in a real browser", async () => {
    const browser = await launchBrowser();
    try {
      for (const path of ["/en", "/ar"]) {
        const response = await fetch(`${worker.origin}${path}`);
        expect(response.status).toBe(200);
        const csp = response.headers.get("content-security-policy") ?? "";
        const hashes = inlineScriptHashes(await response.text());
        expect(hashes.length).toBeGreaterThan(0);
        for (const hash of hashes) expect(csp).toContain(`'${hash}'`);
        expect(csp).not.toContain("nonce-");

        const page = await browser.newPage();
        await installViolationCollector(page);
        const errors = trackPage(page);
        const navigation = await page.goto(`${worker.origin}${path}`, { waitUntil: "load" });
        expect(navigation?.status()).toBe(200);
        expect(await readViolations(page)).toEqual([]);
        expect(errors.errors).toEqual([]);
        expect(await page.locator("main").count()).toBe(1);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });

  it("renders isolated Studio and the /wasm probe cleanly through workerd", async () => {
    const browser = await launchBrowser();
    try {
      const studioPage = await browser.newPage();
      await installViolationCollector(studioPage);
      const studioErrors = trackPage(studioPage);
      const studioResponse = await studioPage.goto(`${worker.origin}/en/studio`, {
        waitUntil: "load",
      });
      expect(studioResponse?.status()).toBe(200);
      expect(await studioPage.evaluate(() => self.crossOriginIsolated)).toBe(true);
      const wasmProbe = await studioPage.evaluate(async () => {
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
      expect(await readViolations(studioPage)).toEqual([]);
      expect(studioErrors.errors).toEqual([]);
      await studioPage.close();
    } finally {
      await browser.close();
    }
  });

  it("serves nonce-CSP 404/reserved HTML in workerd with zero browser violations", async () => {
    const browser = await launchBrowser();
    try {
      for (const path of [
        "/en/unknown",
        "/fr/unknown",
        "/en/studio/does-not-exist",
        "/sitemap.xml",
        "/favicon.ico",
        "/_global-error",
        "/_next/static",
        "/_next/staticfoo",
        "/robots.txtfoo",
        "/robots.txt/x",
      ]) {
        const response = await fetch(`${worker.origin}${path}`);
        expect(response.status, path).toBe(404);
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
        for (const attributes of inlineScripts) expect(attributes, path).toContain(nonce);

        const page = await browser.newPage();
        await installViolationCollector(page);
        const errors = trackPage(page);
        const navigation = await page.goto(`${worker.origin}${path}`, { waitUntil: "load" });
        expect(navigation?.status(), path).toBe(404);
        expect(await page.locator("main").count(), path).toBe(1);
        expect(await readViolations(page), path).toEqual([]);
        const unexpectedErrors = errors.errors.filter(
          (message) => !message.includes("status of 404"),
        );
        expect(unexpectedErrors, path).toEqual([]);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }, 30_000);

  it("proxies same-origin /api/* and forwards RSC session cookies through workerd", async () => {
    stubState.requests = [];
    const api = await fetch(`${worker.origin}/api/echo?probe=worker`, {
      headers: { cookie: "session=worker", "accept-language": "ar-EG" },
    });
    expect(api.status).toBe(200);
    const apiBody = (await api.json()) as { ok: boolean; path: string; cookie: string | null };
    expect(apiBody.ok).toBe(true);
    expect(apiBody.path).toBe("/api/echo?probe=worker");
    expect(apiBody.cookie).toContain("session=worker");
    const apiHit = stubState.requests.find((req) => req.url.startsWith("/api/echo"));
    expect(apiHit?.headers.cookie).toContain("session=worker");
    expect(apiHit?.headers["accept-language"]).toBe("ar-EG");

    stubState.requests = [];
    const rsc = await fetch(`${worker.origin}/en/projects`, {
      headers: { cookie: "session=test" },
    });
    expect(rsc.status).toBe(200);
    const html = await rsc.text();
    expect(html).toContain('data-surface="app"');
    expect(html).toContain("RSC Viewer");
    const meHit = stubState.requests.find((req) => req.url.startsWith("/api/auth/me"));
    expect(meHit?.headers.cookie).toContain("session=test");

    const wasm = await fetch(`${worker.origin}/wasm/csp-probe.txt`);
    expect(wasm.status).toBe(200);
    expect(wasm.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(wasm.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(wasm.headers.get("cross-origin-resource-policy")).toBe("same-origin");

    for (const path of ["/wasm/missing.wasm", "/_next/static/missing.js"]) {
      const missing = await fetch(`${worker.origin}${path}`);
      expect(missing.status, path).toBe(404);
      expect(missing.headers.get("content-type") ?? "", path).toContain("text/plain");
      expect(missing.headers.get("cross-origin-embedder-policy"), path).toBe("require-corp");
      expect(missing.headers.get("cross-origin-resource-policy"), path).toBe("same-origin");
      expect(await missing.text(), path).toBe("Not Found");
    }

    const pageHtml = await (await fetch(`${worker.origin}/en`)).text();
    const scriptPath = /src="(\/_next\/static\/[^"]+\.js)"/.exec(pageHtml)?.[1] ?? "";
    expect(scriptPath).not.toBe("");
    for (const path of [scriptPath, "/_next/static/missing.js", "/wasm/csp-probe.txt"]) {
      await expectMethodNotAllowed(worker.origin, path);
    }
  });
});
