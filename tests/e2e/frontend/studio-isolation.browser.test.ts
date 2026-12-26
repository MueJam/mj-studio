import type { Browser, BrowserContext, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serializeProjectDocument } from "../../../apps/web/src/studio-runtime/projects/project-migrations";
import { createEmptyProject } from "../../../apps/web/src/studio-runtime/projects/project-model";
import {
  installViolationCollector,
  launchBrowser,
  nonceFromCsp,
  type RunningServer,
  readViolations,
  type StubEdgeServer,
  startNextProduction,
  startStubEdgeServer,
  trackPage,
} from "../../../apps/web/tests/routes/next-foundation-helpers";

const CLOUD_OK_UUID = "550e8400-e29b-41d4-a716-446655440000";
const CLOUD_401_UUID = "550e8400-e29b-41d4-a716-446655440001";
const CLOUD_403_UUID = "550e8400-e29b-41d4-a716-446655440002";
const CLOUD_404_UUID = "550e8400-e29b-41d4-a716-446655440003";

const PROJECT_STUBS = new Map<string, { readonly status: number; readonly body: unknown }>([
  [
    CLOUD_OK_UUID,
    {
      status: 200,
      body: {
        project: {
          id: CLOUD_OK_UUID,
          name: "Hasura Reel",
          crated_at: "2026-12-01T10:00:00.000Z",
          blocksJson: JSON.stringify({ version: 2 }),
        },
      },
    },
  ],
  [CLOUD_401_UUID, { status: 401, body: { error: { code: "unauthorized" } } }],
  [CLOUD_403_UUID, { status: 403, body: { error: { code: "forbidden" } } }],
  [CLOUD_404_UUID, { status: 404, body: { error: { code: "not_found" } } }],
]);

let stub: StubEdgeServer;
let server: RunningServer;
let browser: Browser;

async function installProjectApiRoute(context: BrowserContext, calls: string[]): Promise<void> {
  await context.route("**/api/projects/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    calls.push(pathname);
    const id = pathname.slice("/api/projects/".length);
    const match = PROJECT_STUBS.get(id) ?? {
      status: 404,
      body: { error: { code: "not_found" } },
    };
    await route.fulfill({
      status: match.status,
      contentType: "application/json",
      body: JSON.stringify(match.body),
    });
  });
}

async function openStudioPage(
  path: string,
  options: {
    readonly viewport?: { width: number; height: number };
    readonly hasTouch?: boolean;
    readonly apiCalls?: string[];
    readonly authenticated?: boolean;
  } = {},
): Promise<{
  context: BrowserContext;
  page: Page;
  response: Awaited<ReturnType<Page["goto"]>>;
  errors: string[];
}> {
  const context = await browser.newContext({
    ...(options.viewport !== undefined ? { viewport: options.viewport } : {}),
    ...(options.hasTouch !== undefined ? { hasTouch: options.hasTouch } : {}),
  });
  if (options.authenticated) {
    await context.addCookies([
      {
        name: "session",
        value: "test",
        url: server.origin,
      },
    ]);
  }
  if (options.apiCalls !== undefined) {
    await installProjectApiRoute(context, options.apiCalls);
  }
  const page = await context.newPage();
  await installViolationCollector(page);
  const tracker = trackPage(page);
  const response = await page.goto(`${server.origin}${path}`, { waitUntil: "load" });
  return { context, page, response, errors: tracker.errors };
}

function assertIsolationHeaders(headers: Record<string, string>, label: string): string {
  expect(headers["cross-origin-opener-policy"], `${label} COOP`).toBe("same-origin");
  expect(headers["cross-origin-embedder-policy"], `${label} COEP`).toBe("require-corp");
  expect(headers["cross-origin-resource-policy"], `${label} CORP`).toBe("same-origin");
  expect(headers["cache-control"], `${label} Cache-Control`).toBe("private, no-cache");
  const csp = headers["content-security-policy"] ?? "";
  expect(csp, `${label} wasm-unsafe-eval`).toContain("'wasm-unsafe-eval'");
  expect(csp, `${label} worker-src`).toContain("worker-src 'self'");
  const nonce = nonceFromCsp(csp);
  expect(nonce, `${label} nonce`).not.toBe("");
  return nonce;
}

describe("T-069 isolated Studio document, hydration & touch spike (Playwright)", () => {
  beforeAll(async () => {
    stub = await startStubEdgeServer();
    server = await startNextProduction({ EDGE_API_ORIGIN: stub.origin });
    browser = await launchBrowser();
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await stub?.close();
  });

  it("isolates /en/studio and /ar/studio with unique nonces, CORP assets, zero blob workers & hard nav", async () => {
    const en = await openStudioPage("/en/studio", {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    try {
      expect(en.response?.status()).toBe(200);
      const enNonce = assertIsolationHeaders(en.response?.headers() ?? {}, "/en/studio");
      expect(await en.page.evaluate(() => self.crossOriginIsolated)).toBe(true);
      expect(await en.page.locator('body[data-surface="studio"][data-theme="light"]').count()).toBe(
        1,
      );
      await en.page.getByTestId("mobile-timeline-canvas").waitFor({ state: "visible" });
      const scriptSrcs = await en.page.evaluate(() =>
        [...document.querySelectorAll("script[src]")].map((el) => el.getAttribute("src") ?? ""),
      );
      expect(scriptSrcs.length).toBeGreaterThan(0);
      for (const src of scriptSrcs) {
        expect(src.startsWith("blob:")).toBe(false);
        expect(src).not.toMatch(/\/(site|app|auth)\//);
      }
      const firstStatic = scriptSrcs.find((s) => s.startsWith("/_next/static/")) ?? "";
      expect(firstStatic).not.toBe("");
      const assetRes = await fetch(`${server.origin}${firstStatic}`);
      expect(assetRes.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(await readViolations(en.page)).toEqual([]);
      expect(en.errors).toEqual([]);

      await en.page.evaluate(() => {
        (window as Window & { __studioNavMarker?: number }).__studioNavMarker = 42;
      });
      await Promise.all([
        en.page.waitForURL(
          (url) => url.pathname === "/en/projects" || url.pathname === "/en/sign-in",
        ),
        en.page.getByTestId("go-site").click(),
      ]);
      expect(
        await en.page.evaluate(
          () => typeof (window as Window & { __studioNavMarker?: number }).__studioNavMarker,
        ),
      ).toBe("undefined");

      const ar = await openStudioPage("/ar/studio", {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      });
      try {
        expect(ar.response?.status()).toBe(200);
        const arNonce = assertIsolationHeaders(ar.response?.headers() ?? {}, "/ar/studio");
        expect(arNonce).not.toBe(enNonce);
        expect(await ar.page.locator('html[lang="ar"][dir="rtl"]').count()).toBe(1);
        await ar.page.getByTestId("mobile-timeline-canvas").waitFor({ state: "visible" });
        expect(await readViolations(ar.page)).toEqual([]);
        expect(ar.errors).toEqual([]);
      } finally {
        await ar.context.close();
      }
    } finally {
      await en.context.close();
    }
  }, 30_000);

  it("returns isolated HTTP 404 for invalid studio route IDs (Option A)", async () => {
    const res = await openStudioPage("/en/studio/does-not-exist");
    try {
      expect(res.response?.status()).toBe(404);
      assertIsolationHeaders(res.response?.headers() ?? {}, "/en/studio/does-not-exist");
      expect(
        await res.page.locator('body[data-surface="studio"][data-theme="light"]').count(),
      ).toBe(1);
      await res.page.getByTestId("studio-route-not-found").waitFor({ state: "visible" });
    } finally {
      await res.context.close();
    }
  });

  it("redirects unauth cloud UUIDs to /sign-in, hydrates auth 200/401/403/404, keeps local-* OPFS-only", async () => {
    const calls: string[] = [];

    // Unauthenticated server-side redirect goes directly to canonical /en/sign-in (zero double-hop)
    const anonRes = await fetch(`${server.origin}/en/studio/${CLOUD_OK_UUID}`, {
      redirect: "manual",
    });
    expect(anonRes.status).toBe(307);
    expect(anonRes.headers.get("location")).toBe(
      `/en/sign-in?next=${encodeURIComponent(`/en/studio/${CLOUD_OK_UUID}`)}`,
    );

    const ok = await openStudioPage(`/en/studio/${CLOUD_OK_UUID}`, {
      apiCalls: calls,
      authenticated: true,
    });
    try {
      expect(ok.response?.status()).toBe(200);
      assertIsolationHeaders(ok.response?.headers() ?? {}, `/en/studio/${CLOUD_OK_UUID}`);
      expect(await ok.page.evaluate(() => self.crossOriginIsolated)).toBe(true);
      const badge = ok.page.getByTestId("studio-source-badge");
      await badge.waitFor({ state: "visible" });
      expect(await ok.page.getByText("Hasura Reel").count()).toBeGreaterThan(0);
      expect(await badge.getAttribute("data-source")).toBe("cloud");
    } finally {
      await ok.context.close();
    }

    const unauth = await openStudioPage(`/en/studio/${CLOUD_401_UUID}`, {
      apiCalls: calls,
      authenticated: true,
    });
    try {
      await unauth.page.getByTestId("studio-unauthenticated").waitFor({ state: "visible" });
      const href = await unauth.page.getByTestId("studio-sign-in-link").getAttribute("href");
      expect(href).toBe(`/en/sign-in?next=${encodeURIComponent(`/en/studio/${CLOUD_401_UUID}`)}`);
    } finally {
      await unauth.context.close();
    }

    const forb = await openStudioPage(`/en/studio/${CLOUD_403_UUID}`, {
      apiCalls: calls,
      authenticated: true,
    });
    try {
      await forb.page.getByTestId("studio-forbidden").waitFor({ state: "visible" });
    } finally {
      await forb.context.close();
    }

    const nf = await openStudioPage(`/en/studio/${CLOUD_404_UUID}`, {
      apiCalls: calls,
      authenticated: true,
    });
    try {
      const node = nf.page.getByTestId("studio-not-found");
      await node.waitFor({ state: "visible" });
      expect(await node.getAttribute("data-scope")).toBe("cloud");
    } finally {
      await nf.context.close();
    }

    calls.length = 0;
    const localMiss = await openStudioPage("/en/studio/local-missing-demo", { apiCalls: calls });
    try {
      const node = localMiss.page.getByTestId("studio-not-found");
      await node.waitFor({ state: "visible" });
      expect(await node.getAttribute("data-scope")).toBe("local");
      expect(calls.filter((u) => u.includes("local-missing-demo"))).toEqual([]);
    } finally {
      await localMiss.context.close();
    }

    const localHit = await openStudioPage("/en/studio", { apiCalls: calls });
    try {
      const seedJson = await serializeProjectDocument(
        createEmptyProject("local-spike-demo", "Device OPFS Project", 1_700_000_000_000),
      );
      await localHit.page.evaluate(async (payload) => {
        const root = await navigator.storage.getDirectory();
        const appDir = await root.getDirectoryHandle("muejam-studio", { create: true });
        const projectsDir = await appDir.getDirectoryHandle("projects", { create: true });
        const file = await projectsDir.getFileHandle("local-spike-demo.json", { create: true });
        const writer = await file.createWritable();
        await writer.write(payload);
        await writer.close();
      }, seedJson);
      await localHit.page.goto(`${server.origin}/en/studio/local-spike-demo`, {
        waitUntil: "load",
      });
      const badge = localHit.page.getByTestId("studio-source-badge");
      await badge.waitFor({ state: "visible" });
      expect(await localHit.page.getByText("Device OPFS Project").count()).toBeGreaterThan(0);
      expect(await badge.getAttribute("data-source")).toBe("opfs");
      expect(calls.filter((u) => u.includes("local-spike-demo"))).toEqual([]);
    } finally {
      await localHit.context.close();
    }
  }, 30_000);

  async function dragCanvasScrub(page: Page): Promise<void> {
    const box = await page.getByTestId("mobile-timeline-canvas").boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.5);
    await page.mouse.up();
  }

  async function verifyTouchSpikeLocale(locale: "en" | "ar"): Promise<void> {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await installViolationCollector(page);
    const { errors } = trackPage(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true });
    });
    await page.goto(`${server.origin}/${locale}/studio`, { waitUntil: "load" });
    try {
      const canvas = page.getByTestId("mobile-timeline-canvas");
      await canvas.waitFor({ state: "visible" });
      const banner = page.getByTestId("capability-fallback");
      await banner.waitFor({ state: "visible" });
      expect((await banner.textContent()) ?? "").not.toContain("WEBGPU_UNSUPPORTED");
      if (locale === "ar") {
        const bodyText = (await page.locator("body").textContent()) ?? "";
        expect(bodyText).toContain("الفاحص");
        expect(bodyText).toContain("المسارات");
        expect(bodyText).toContain("الوسائط");
        expect(bodyText).toContain("تصدير");
        expect(bodyText).not.toMatch(/\b(seed|opfs|cloud)\b/);
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${locale} horizontal overflow`).toBeLessThanOrEqual(0);
      await dragCanvasScrub(page);
      expect(Number(await canvas.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
      expect(await canvas.evaluate((el) => el.closest("[dir]")?.getAttribute("dir"))).toBe("ltr");
      await page.getByTestId("mobile-zoom-in").click();
      expect(await page.getByTestId("mobile-zoom-readout").textContent()).toBe("1.25x");
      await page.getByTestId("mobile-zoom-out").click();
      expect(await page.getByTestId("mobile-zoom-readout").textContent()).toBe("1.00x");
      const decline = page.getByTestId("consent-decline");
      if (await decline.isVisible()) {
        await decline.click();
        await page.getByTestId("consent-banner").waitFor({ state: "hidden" });
      }
      const trigger = page.getByTestId("open-mobile-inspector");
      await trigger.click();
      await page.getByTestId("mobile-inspector-sheet").waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await page.getByTestId("mobile-inspector-sheet").waitFor({ state: "hidden" });
      const focusReturned = await trigger.evaluate((el) => {
        const btn = el.closest("button") ?? el;
        return document.activeElement === btn || btn.contains(document.activeElement);
      });
      expect(focusReturned, `${locale} sheet focus restore`).toBe(true);
      const renderCount = Number(
        (await page.locator("[data-render-count]").first().getAttribute("data-render-count")) ??
          "0",
      );
      expect(renderCount).toBeGreaterThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }

  it("proves 390x844 touch spike in EN and AR (LTR time axis, Sheet Escape/focus, zero overflow)", async () => {
    await verifyTouchSpikeLocale("en");
    await verifyTouchSpikeLocale("ar");
  }, 30_000);
});
