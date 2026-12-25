import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FILM_FIRST_FRAME_BUDGET_BYTES,
  firstFrameBudgetBytes,
} from "../../../apps/web/src/modules/marketing/film";
import { axeViolations } from "../../../apps/web/tests/design-system/design-system-browser-helpers";
import {
  installViolationCollector,
  launchBrowser,
  type RunningServer,
  readViolations,
  startNextProduction,
  trackPage,
} from "../../../apps/web/tests/routes/next-foundation-helpers";

const MAX_MARKETING_JS_GZ_BYTES = 150 * 1024;
const MAX_LCP_MS = 2_000;
const MAX_CLS = 0.03;
const MAX_INP_MS = 200;

interface VitalsSnapshot {
  readonly lcpMs: number;
  readonly cls: number;
  readonly inpMs: number;
}

interface JsBudgetReport {
  readonly chunkCount: number;
  readonly transferBytes: number;
  readonly compressedBytes: number;
  readonly encodedSample: string;
}

let edgeMode: "anon" | "down" = "anon";
let edgeStub: Server;
let edgeOrigin = "";
let server: RunningServer;
let browser: Browser;

async function startToggleEdgeStub(): Promise<void> {
  edgeStub = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (edgeMode === "down") {
      res.writeHead(503);
      res.end(JSON.stringify({ error: { code: "service_unavailable" } }));
      return;
    }
    if (req.url?.startsWith("/api/auth/get-session")) {
      res.writeHead(200);
      res.end("null");
      return;
    }
    if (req.url?.startsWith("/api/auth/me")) {
      res.writeHead(401);
      res.end(JSON.stringify({ error: { code: "unauthorized" } }));
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: { code: "not_found" } }));
  });
  await new Promise<void>((done) => edgeStub.listen(0, "127.0.0.1", done));
  const addr = edgeStub.address();
  edgeOrigin = `http://127.0.0.1:${typeof addr === "object" && addr !== null ? addr.port : 0}`;
}

async function installVitalsObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = { lcpMs: 0, cls: 0, inpMs: 0 };
    const win = window as unknown as {
      __mjVitals: typeof state;
      __mjLcpObs?: PerformanceObserver;
    };
    win.__mjVitals = state;
    try {
      const lcpObs = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) state.lcpMs = last.startTime;
      });
      lcpObs.observe({ type: "largest-contentful-paint", buffered: true });
      win.__mjLcpObs = lcpObs;
    } catch {
      /* unsupported */
    }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
          if (!shift.hadRecentInput && typeof shift.value === "number") {
            state.cls += shift.value;
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {
      /* unsupported */
    }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration > state.inpMs) state.inpMs = entry.duration;
        }
      }).observe({
        type: "event",
        buffered: true,
        durationThreshold: 0,
      } as PerformanceObserverInit);
    } catch {
      /* unsupported */
    }
  });
}

function extractEntryScriptUrls(initialHtml: string): Set<string> {
  const entryUrls: string[] = [];
  for (const tagMatch of initialHtml.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
    const fullTag = tagMatch[0];
    const src = tagMatch[1] ?? "";
    if (/nomodule/i.test(fullTag)) continue;
    if (!src.includes("/_next/static/chunks/") || !src.endsWith(".js")) continue;
    entryUrls.push(new URL(src, server.origin).href);
  }
  return new Set(entryUrls);
}

async function probeCompressedChunkBytes(
  url: string,
  encodedBodySize: number,
): Promise<{ readonly bytes: number; readonly encoding: string }> {
  const probe = await fetch(url, { headers: { "accept-encoding": "gzip, br" } });
  const encoding = probe.headers.get("content-encoding") ?? "";
  if (encoding === "gzip" || encoding === "br") {
    return {
      bytes: encodedBodySize || (await probe.arrayBuffer()).byteLength,
      encoding,
    };
  }
  return {
    bytes: gzipSync(Buffer.from(await probe.arrayBuffer())).byteLength,
    encoding: "identity->gzip",
  };
}

async function measureCompressedJs(page: Page, initialHtml: string): Promise<JsBudgetReport> {
  const entrySet = extractEntryScriptUrls(initialHtml);
  const resources = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .filter((e) => e.name.includes("/_next/static/chunks/") && e.name.endsWith(".js"))
      .map((e) => {
        const r = e as PerformanceResourceTiming;
        return {
          name: r.name,
          transferSize: r.transferSize || 0,
          encodedBodySize: r.encodedBodySize || 0,
        };
      }),
  );
  const resourceMap = new Map(resources.map((r) => [r.name, r]));
  let transferBytes = 0;
  let compressedBytes = 0;
  let encodedSample = "none";

  for (const url of entrySet) {
    const res = resourceMap.get(url);
    transferBytes += res?.transferSize ?? 0;
    const measured = await probeCompressedChunkBytes(url, res?.encodedBodySize ?? 0);
    encodedSample = measured.encoding;
    compressedBytes += measured.bytes;
  }
  return { chunkCount: entrySet.size, transferBytes, compressedBytes, encodedSample };
}

async function measureHomeLocale(
  locale: "en" | "ar",
  profile: {
    readonly label: string;
    readonly width: number;
    readonly height: number;
    readonly isMobile: boolean;
  },
): Promise<void> {
  const ctx = await browser.newContext({
    viewport: { width: profile.width, height: profile.height },
    isMobile: profile.isMobile,
    hasTouch: profile.isMobile,
  });
  const page = await ctx.newPage();
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "content-type": "application/json" },
      body: "null",
    });
  });
  const analyticsCalls: string[] = [];
  page.on("request", (req) => {
    const u = req.url();
    if (u.includes("/ingest/") || u.includes("posthog")) analyticsCalls.push(u);
  });
  await installVitalsObservers(page);
  await installViolationCollector(page);
  const tracker = trackPage(page);
  try {
    const res = await page.goto(`${server.origin}/${locale}`, { waitUntil: "load" });
    expect(res?.status()).toBe(200);
    const initialHtml = (await res?.text()) ?? "";
    await page.evaluate(() => document.fonts.ready);
    await page.getByTestId("hero-film-player").waitFor({ state: "visible" });
    // Wait for hero image decode & initial LCP paint BEFORE user input (click stops LCP emission).
    await page.evaluate(async () => {
      const img = document.querySelector('[data-testid="hero-film-player"] img');
      if (img instanceof HTMLImageElement && !img.complete) {
        await img.decode().catch(() => {});
      }
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
    await page
      .waitForFunction(
        () => {
          const win = window as unknown as {
            __mjVitals: VitalsSnapshot;
            __mjLcpObs?: PerformanceObserver;
          };
          const recs = win.__mjLcpObs?.takeRecords() ?? [];
          const last = recs[recs.length - 1];
          if (last) win.__mjVitals.lcpMs = Math.max(win.__mjVitals.lcpMs, last.startTime);
          return win.__mjVitals.lcpMs > 0;
        },
        undefined,
        { timeout: 3_000 },
      )
      .catch(() => {});

    // Exercise a real interactive control to finalize CLS and measure INP
    await page.getByTestId("hero-film-toggle").click();
    await page.waitForTimeout(150);

    const vitals = await page.evaluate(() => {
      const state = (window as unknown as { __mjVitals: VitalsSnapshot }).__mjVitals;
      const lcpEntries = performance.getEntriesByType("largest-contentful-paint");
      const lastLcp = lcpEntries[lcpEntries.length - 1];
      return {
        lcpMs: Math.max(state.lcpMs, lastLcp?.startTime ?? 0),
        cls: state.cls,
        inpMs: state.inpMs,
      };
    });
    const js = await measureCompressedJs(page, initialHtml);
    console.log(
      `[T-073] /${locale} (${profile.label}) JS: ${js.compressedBytes} B compressed (${js.encodedSample}), ${js.transferBytes} B transfer, ${js.chunkCount} chunks (cap ${MAX_MARKETING_JS_GZ_BYTES} B) | LCP=${vitals.lcpMs.toFixed(1)}ms CLS=${vitals.cls.toFixed(4)} INP=${vitals.inpMs.toFixed(1)}ms`,
    );

    expect(
      js.compressedBytes,
      `/${locale} (${profile.label}) marketing JS gz budget`,
    ).toBeLessThanOrEqual(MAX_MARKETING_JS_GZ_BYTES);
    expect(vitals.lcpMs, `/${locale} (${profile.label}) LCP`).toBeGreaterThan(0);
    expect(vitals.lcpMs, `/${locale} (${profile.label}) LCP <= 2.0s`).toBeLessThanOrEqual(
      MAX_LCP_MS,
    );
    expect(vitals.cls, `/${locale} (${profile.label}) CLS <= 0.03`).toBeLessThanOrEqual(MAX_CLS);
    expect(vitals.inpMs, `/${locale} (${profile.label}) INP <= 200ms`).toBeLessThanOrEqual(
      MAX_INP_MS,
    );
    expect(analyticsCalls, `/${locale} (${profile.label}) zero analytics before consent`).toEqual(
      [],
    );
    expect(
      await page.evaluate(() => document.cookie),
      `/${locale} zero cookies before consent`,
    ).toBe("");
    expect(await readViolations(page)).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);
    expect(tracker.errors).toEqual([]);

    if (profile.isMobile) {
      const menuLabel = locale === "ar" ? "فتح القائمة" : "Open menu";
      await page.getByRole("button", { name: menuLabel }).click();
      await page.locator("dialog[open]").waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      expect(await page.locator("dialog[open]").count()).toBe(0);
    } else {
      await page.keyboard.press("Tab");
      const focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? "");
      expect(["A", "BUTTON", "SUMMARY", "INPUT"]).toContain(focusedTag);
    }
  } finally {
    await ctx.close();
  }
}

describe("T-073 release budgets, vitals, consent, offline & Studio viewports (Playwright)", () => {
  beforeAll(async () => {
    await startToggleEdgeStub();
    server = await startNextProduction({ EDGE_API_ORIGIN: edgeOrigin });
    browser = await launchBrowser();
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await new Promise<void>((done) => edgeStub?.close(() => done()));
  });

  it("enforces mobile+desktop /en and /ar <=150 KiB gz JS, LCP/CLS/INP, first-frame <=300 KiB & zero pre-consent analytics/cookies", async () => {
    expect(firstFrameBudgetBytes()).toBeLessThanOrEqual(FILM_FIRST_FRAME_BUDGET_BYTES);
    await measureHomeLocale("en", { label: "desktop", width: 1440, height: 900, isMobile: false });
    await measureHomeLocale("ar", { label: "desktop", width: 1440, height: 900, isMobile: false });
    await measureHomeLocale("en", { label: "mobile", width: 390, height: 844, isMobile: true });
    await measureHomeLocale("ar", { label: "mobile", width: 390, height: 844, isMobile: true });
  }, 60_000);

  it("honors reduced motion, handles 503 backend outages cleanly & isolates 3 Studio viewports", async () => {
    const reducedCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce",
    });
    const reducedPage = await reducedCtx.newPage();
    try {
      await reducedPage.goto(`${server.origin}/en`, { waitUntil: "load" });
      await reducedPage.waitForSelector(
        '[data-testid="hero-film-player"][data-reduced-motion="true"]',
      );
      const film = reducedPage.getByTestId("hero-film-player");
      expect(await film.getAttribute("data-reduced-motion")).toBe("true");
      expect(await film.getAttribute("data-playing")).toBe("false");
    } finally {
      await reducedCtx.close();
    }

    // Backend outage on /en/projects (with session cookie) must NOT loop to /sign-in; renders error <h1>
    edgeMode = "down";
    const outageCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await outageCtx.addCookies([{ name: "session", value: "test", url: server.origin }]);
    const outagePage = await outageCtx.newPage();
    try {
      await outagePage.goto(`${server.origin}/en/projects`, { waitUntil: "load" });
      expect(new URL(outagePage.url()).pathname).toBe("/en/projects");
      await outagePage.locator("h1").first().waitFor({ state: "visible" });
    } finally {
      edgeMode = "anon";
      await outageCtx.close();
    }

    // 3 Studio viewport classes with isolation + zero horizontal overflow
    const viewports = [
      { width: 390, height: 844, isMobile: true, expected: "mobile-timeline-canvas" },
      { width: 768, height: 1024, isMobile: true, expected: "mobile-timeline-canvas" },
      { width: 1280, height: 800, isMobile: false, expected: "studio-workspace" },
    ] as const;

    for (const vp of viewports) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.isMobile,
        isMobile: vp.isMobile,
      });
      const page = await ctx.newPage();
      try {
        const res = await page.goto(`${server.origin}/en/studio`, { waitUntil: "load" });
        expect(res?.status()).toBe(200);
        expect(res?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
        expect(res?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
        expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
        await page.getByTestId(vp.expected).waitFor({ state: "visible" });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        expect(overflow, `Studio overflow at ${vp.width}x${vp.height}`).toBe(false);
      } finally {
        await ctx.close();
      }
    }
  }, 60_000);
});
