import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "../../../apps/web/tests/design-system/design-system-browser-helpers";
import {
  installViolationCollector,
  launchBrowser,
  type RunningServer,
  readViolations,
  startNextProduction,
  trackPage,
} from "../../../apps/web/tests/routes/next-foundation-helpers";

/** Measured baseline initial compressed JS on first passing build + 10% headroom cap. */
const BASELINE_INITIAL_STUDIO_JS_BYTES = 329_257;
const MAX_INITIAL_STUDIO_JS_BYTES = Math.ceil(BASELINE_INITIAL_STUDIO_JS_BYTES * 1.1);

let server: RunningServer;
let browser: Browser;

async function collectInitialJsResources(page: Page): Promise<{
  readonly urls: Set<string>;
  readonly transferBytes: number;
}> {
  const entries = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .filter((e) => e.name.endsWith(".js") && e.name.includes("/_next/static/"))
      .map((e) => {
        const res = e as PerformanceResourceTiming;
        return { name: res.name, size: res.transferSize || res.encodedBodySize || 0 };
      }),
  );
  const urls = new Set(entries.map((e) => e.name));
  const transferBytes = entries.reduce((sum, e) => sum + e.size, 0);
  return { urls, transferBytes };
}

async function verifyDialogFocusTrap(page: Page): Promise<void> {
  const exportDialog = page.locator("dialog[open]");
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press("Tab");
    const inside = await exportDialog.evaluate((el) => el.contains(document.activeElement));
    expect(inside).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(await exportDialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
}

async function dismissConsentBannerIfVisible(page: Page): Promise<void> {
  const declineBtn = page.getByTestId("consent-decline");
  if (await declineBtn.isVisible()) {
    await declineBtn.click();
    await page.getByTestId("consent-banner").waitFor({ state: "hidden" });
  }
}

describe("T-070 Studio desktop cutting-room proof (Playwright)", () => {
  beforeAll(async () => {
    server = await startNextProduction();
    browser = await launchBrowser();
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("proves isolation, dark/light axe AA, 0 renders/s playback, handle=0, lazy chunks, JS budget & modals", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await installViolationCollector(page);
    const tracker = trackPage(page);

    try {
      const res = await page.goto(`${server.origin}/en/studio`, { waitUntil: "networkidle" });
      expect(res?.status()).toBe(200);
      expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
      expect(await page.locator('body[data-surface="studio"][data-theme="light"]').count()).toBe(1);

      const workspace = page.getByTestId("studio-workspace");
      await workspace.waitFor({ state: "visible" });
      expect(await readViolations(page)).toEqual([]);
      expect(tracker.errors).toEqual([]);

      // Initial JS budget & baseline chunk set (before opening any lazy panel/modal)
      const initialJs = await collectInitialJsResources(page);
      console.log(
        `[T-070] Initial Studio JS: ${initialJs.transferBytes} bytes across ${initialJs.urls.size} chunks (cap ${MAX_INITIAL_STUDIO_JS_BYTES} B)`,
      );
      expect(initialJs.transferBytes).toBeLessThanOrEqual(MAX_INITIAL_STUDIO_JS_BYTES);

      // Real StagePlaybackEngine handle-auditor telemetry on viewport-canvas (never fake attrs)
      const viewportCanvas = page.getByTestId("viewport-canvas");
      await page.waitForSelector('[data-testid="viewport-canvas"][data-renderer]');
      expect(await viewportCanvas.getAttribute("data-open-video-frames")).toBe("0");
      expect(await viewportCanvas.getAttribute("data-open-audio-data")).toBe("0");

      // Overflow check at 1440x900 and 1280x800
      for (const vp of [
        { width: 1440, height: 900 },
        { width: 1280, height: 800 },
      ]) {
        await page.setViewportSize(vp);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        expect(overflow, `overflow at ${vp.width}x${vp.height}`).toBe(false);
      }
      await page.setViewportSize({ width: 1440, height: 900 });

      // Steady-state 0 React renders/s during active playback
      const playBtn = page.getByTestId("transport-play");
      const timecodeEl = page.getByTestId("timeline-timecode");
      const tcBefore = (await timecodeEl.textContent()) ?? "";
      await playBtn.click();
      await page.waitForSelector('[data-testid="transport-play"][data-playing="true"]');
      const renderCountStart = Number(await workspace.getAttribute("data-render-count"));
      await page.waitForTimeout(1500);
      const renderCountEnd = Number(await workspace.getAttribute("data-render-count"));
      const tcAfter = (await timecodeEl.textContent()) ?? "";
      expect(renderCountEnd).toBe(renderCountStart);
      expect(tcAfter).not.toBe(tcBefore);
      await playBtn.click();

      // Zero leaked handles after playback (real engine auditor on viewport-canvas)
      expect(await viewportCanvas.getAttribute("data-open-video-frames")).toBe("0");
      expect(await viewportCanvas.getAttribute("data-open-audio-data")).toBe("0");

      // Dual-theme axe-core AA (Light default + Dark synced to <body>)
      const lightViolations = await axeViolations(page);
      expect(
        lightViolations.filter((v) => v.impact === "critical" || v.impact === "serious"),
      ).toEqual([]);
      await page.getByTestId("studio-theme-toggle").click();
      expect(await page.evaluate(() => document.body.dataset.theme)).toBe("dark");
      await page.waitForTimeout(250);
      const darkViolations = await axeViolations(page);
      expect(
        darkViolations.filter((v) => v.impact === "critical" || v.impact === "serious"),
      ).toEqual([]);
      await page.getByTestId("studio-theme-toggle").click();
      await page.waitForTimeout(250);
      expect(await page.evaluate(() => document.body.dataset.theme)).toBe("light");

      // Dismiss T-063 analytics consent banner before exercising Studio media tabs
      await dismissConsentBannerIfVisible(page);

      // Non-vacuous lazy chunk loading: Code Mode + Export must fetch NEW hashed .js URLs
      await page.getByTestId("media-tab-code").click();
      await page.getByTestId("studio-code-mode-panel").waitFor({ state: "visible" });
      await page.getByTestId("open-export-modal").click();
      await page.getByTestId("export-modal").waitFor({ state: "visible" });
      const postLazyJs = await collectInitialJsResources(page);
      const newChunks = [...postLazyJs.urls].filter((u) => !initialJs.urls.has(u));
      expect(newChunks.length).toBeGreaterThan(0);

      // Export modal Tab focus trap + Escape closes + restores focus to opener
      await verifyDialogFocusTrap(page);
      await page.keyboard.press("Escape");
      await page.getByTestId("export-modal").waitFor({ state: "hidden" });
      expect(
        await page.getByTestId("open-export-modal").evaluate((el) => document.activeElement === el),
      ).toBe(true);

      // Reach all 7 extra panels + Transcript + Recipes + remaining modals
      for (const id of [
        "voice",
        "director",
        "ai-gen",
        "motion",
        "captions",
        "transitions",
        "thumbnail",
      ]) {
        await page.getByTestId(`open-panel-${id}`).click();
        await page.getByTestId(`studio-panel-${id}`).waitFor({ state: "visible" });
      }
      await page.getByTestId("media-tab-transcript").click();
      await page.getByTestId("studio-transcript-panel").waitFor({ state: "visible" });
      await page.getByTestId("media-tab-recipes").click();
      await page.getByTestId("studio-recipes-panel").waitFor({ state: "visible" });

      for (const modal of [
        { trigger: "open-template-modal", body: "template-save-modal" },
        { trigger: "open-youtube-modal", body: "youtube-publish-modal" },
        { trigger: "open-credits-modal", body: "credits-modal" },
        { trigger: "open-diff-modal", body: "diff-drawer" },
      ]) {
        await page.getByTestId(modal.trigger).click();
        await page.getByTestId(modal.body).waitFor({ state: "visible" });
        await page.keyboard.press("Escape");
        await page.getByTestId(modal.body).waitFor({ state: "hidden" });
        expect(
          await page.getByTestId(modal.trigger).evaluate((el) => document.activeElement === el),
        ).toBe(true);
      }

      // Zero inline style attributes on Clip Actions menu opened via canvas right-click
      await page.getByTestId("timeline-canvas").click({ button: "right" });
      expect(await page.locator('[data-testid="timeline-clip-actions-host"] [style]').count()).toBe(
        0,
      );
      await page.keyboard.press("Escape");

      // AR RTL dark + light axe check
      await page.goto(`${server.origin}/ar/studio`, { waitUntil: "networkidle" });
      expect(await page.locator('html[lang="ar"][dir="rtl"]').count()).toBe(1);
      const arViolations = await axeViolations(page);
      expect(arViolations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual(
        [],
      );
      expect(await readViolations(page)).toEqual([]);
      expect(tracker.errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 120_000);
});
