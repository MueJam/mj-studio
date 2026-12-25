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

let server: RunningServer;
let browser: Browser;

async function dismissConsentIfVisible(page: Page): Promise<void> {
  const decline = page.getByTestId("consent-decline");
  if (await decline.isVisible()) {
    await decline.click();
    await page.getByTestId("consent-banner").waitFor({ state: "hidden" });
  }
}

async function assertMinTouchTargets(page: Page, selector: string, label: string): Promise<void> {
  const small = await page.locator(selector).evaluateAll((els) =>
    els
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          text: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
          w: r.width,
          h: r.height,
        };
      })
      .filter((m) => m.w > 0 && m.h > 0 && (m.w < 43.5 || m.h < 43.5)),
  );
  expect(small, `${label} < 44x44px`).toEqual([]);
}

async function verifyPlayback(page: Page, shellTestId: string, readoutId: string): Promise<void> {
  const shell = page.getByTestId(shellTestId);
  const playBtn = page.getByTestId("transport-play");
  const readout = page.getByTestId(readoutId);
  const tcBefore = (await readout.textContent()) ?? "";
  await playBtn.click();
  await page.waitForSelector('[data-testid="transport-play"][data-playing="true"]');
  const rcStart = Number(await shell.getAttribute("data-render-count"));
  await page.waitForTimeout(1500);
  const rcEnd = Number(await shell.getAttribute("data-render-count"));
  const tcAfter = (await readout.textContent()) ?? "";
  expect(rcEnd, "0 React renders during playback").toBe(rcStart);
  expect(tcAfter, "playhead timecode advances").not.toBe(tcBefore);
  await playBtn.click();
}

async function testPinchAndPan(page: Page): Promise<void> {
  const canvas = page.getByTestId("mobile-timeline-canvas");
  const before = Number(await canvas.getAttribute("data-zoom"));
  await canvas.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cy = r.top + r.height * 0.5;
    const send = (type: string, id: number, x: number) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: "touch",
          clientX: x,
          clientY: cy,
        }),
      );
    send("pointerdown", 1, r.left + r.width * 0.4);
    send("pointerdown", 2, r.left + r.width * 0.6);
    send("pointermove", 1, r.left + r.width * 0.2);
    send("pointermove", 2, r.left + r.width * 0.8);
    send("pointerup", 1, r.left + r.width * 0.2);
    send("pointerup", 2, r.left + r.width * 0.8);
  });
  expect(Number(await canvas.getAttribute("data-zoom")), "pinch zoom increased").toBeGreaterThan(
    before,
  );
  const pan = page.getByTestId("mobile-timeline-pan");
  await pan.waitFor({ state: "visible" });
  await pan.fill("40");
  expect(Number(await canvas.getAttribute("data-scroll-x"))).toBeGreaterThan(0);
}

describe("T-071 Studio mobile & tablet touch editing proof (Playwright)", () => {
  beforeAll(async () => {
    server = await startNextProduction();
    browser = await launchBrowser();
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("proves 390x844 EN full edit/playback/export flows, touch gestures, 4 sheets & axe AA", async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      acceptDownloads: true,
    });
    const page = await context.newPage();
    await installViolationCollector(page);
    const tracker = trackPage(page);

    try {
      const res = await page.goto(`${server.origin}/en/studio`, { waitUntil: "networkidle" });
      expect(res?.status()).toBe(200);
      expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
      expect(await readViolations(page)).toEqual([]);
      expect(tracker.errors).toEqual([]);

      const shell = page.getByTestId("studio-mobile-shell");
      await shell.waitFor({ state: "visible" });
      expect(await shell.getAttribute("data-coarse-pointer")).toBe("true");
      await dismissConsentIfVisible(page);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "390x844 overflow").toBeLessThanOrEqual(0);
      const canvas = page.getByTestId("mobile-timeline-canvas");
      expect(await canvas.evaluate((el) => getComputedStyle(el).touchAction)).toBe("none");
      expect(await shell.evaluate((el) => getComputedStyle(el).touchAction)).not.toBe("none");
      expect(
        await page.locator("body").evaluate((el) => getComputedStyle(el).touchAction),
      ).not.toBe("none");

      // 44x44px hit targets on header, zoom, dock & clip strip
      await assertMinTouchTargets(
        page,
        '[data-testid="mobile-studio-header"] button, [data-testid="mobile-studio-header"] a',
        "header",
      );
      await assertMinTouchTargets(
        page,
        '[data-testid="mobile-zoom-in"], [data-testid="mobile-zoom-out"]',
        "zoom",
      );
      await assertMinTouchTargets(page, '[data-testid="mobile-thumb-dock"] button', "dock");
      await assertMinTouchTargets(page, '[data-testid="mobile-clip-action-strip"] button', "strip");

      const viewport = page.getByTestId("viewport-canvas");
      await page.waitForSelector('[data-testid="viewport-canvas"][data-renderer]');
      expect(await viewport.getAttribute("data-open-video-frames")).toBe("0");
      expect(await viewport.getAttribute("data-open-audio-data")).toBe("0");

      expect(await axeViolations(page), "EN mobile dark axe").toEqual([]);
      await page.getByTestId("mobile-theme-toggle").click();
      expect(await shell.getAttribute("data-theme")).toBe("light");
      expect(await axeViolations(page), "EN mobile light axe").toEqual([]);
      await page.getByTestId("mobile-theme-toggle").click();

      // Coarse-pointer shortcut suppression
      await page.keyboard.press("Space");
      await page.waitForTimeout(150);
      expect(await page.getByTestId("transport-play").getAttribute("data-playing")).toBe("false");

      // Pinch zoom + pan slider + keyboard slider step
      await testPinchAndPan(page);
      await canvas.focus();
      await page.keyboard.press("ArrowRight");
      expect(Number(await canvas.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(1000);

      // Real steady-state 0 renders/s playback
      await verifyPlayback(page, "studio-mobile-shell", "mobile-stage-readout");

      // Inspector sheet: aspect ratio sync + trim mutation + Escape focus restore
      const inspBtn = page.getByTestId("open-mobile-inspector");
      await inspBtn.click();
      const inspSheet = page.getByTestId("mobile-inspector-sheet");
      await inspSheet.waitFor({ state: "visible" });
      const beforeDur = (await inspSheet.locator(".font-mono").first().textContent()) ?? "";
      await inspSheet.getByRole("button", { name: "Extend end" }).click();
      const afterDur = (await inspSheet.locator(".font-mono").first().textContent()) ?? "";
      expect(afterDur, "trim nudge updates clip duration").not.toBe(beforeDur);
      await inspSheet.getByLabel("Aspect ratio").selectOption("9:16");
      expect(await page.getByTestId("viewport-frame").getAttribute("data-aspect")).toBe("9:16");
      await page.keyboard.press("Escape");
      await inspSheet.waitFor({ state: "hidden" });
      expect(await inspBtn.evaluate((el) => document.activeElement === el)).toBe(true);

      // Tracks sheet: reorder mutation
      const tracksBtn = page.getByTestId("open-mobile-tracks");
      await tracksBtn.click();
      const tracksSheet = page.getByTestId("mobile-tracks-sheet");
      await tracksSheet.waitFor({ state: "visible" });
      const orderBefore = await tracksSheet
        .locator("[data-track-id]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-track-id")));
      const moveBtns = tracksSheet.getByRole("button", { name: /Move down/ });
      const count = await moveBtns.count();
      for (let i = 0; i < count; i += 1) {
        if (await moveBtns.nth(i).isEnabled()) {
          await moveBtns.nth(i).click();
          break;
        }
      }
      const orderAfter = await tracksSheet
        .locator("[data-track-id]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-track-id")));
      expect(orderAfter, "track reorder mutated order").not.toEqual(orderBefore);
      await page.keyboard.press("Escape");
      await tracksSheet.waitFor({ state: "hidden" });
      expect(await tracksBtn.evaluate((el) => document.activeElement === el)).toBe(true);

      // Media sheet: Local badge & explicit Upload to Cloud
      const mediaBtn = page.getByTestId("open-mobile-media");
      await mediaBtn.click();
      const mediaSheet = page.getByTestId("mobile-media-sheet");
      await mediaSheet.waitFor({ state: "visible" });
      expect(await mediaSheet.getByText("Local").count()).toBeGreaterThan(0);
      expect(
        await mediaSheet.getByRole("button", { name: "Upload to Cloud" }).count(),
      ).toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await mediaSheet.waitFor({ state: "hidden" });
      expect(await mediaBtn.evaluate((el) => document.activeElement === el)).toBe(true);

      // Export sheet: LUFS validation, honest disabled encode & real JSON download
      const exportBtn = page.getByTestId("open-mobile-export");
      await exportBtn.click();
      const exportSheet = page.getByTestId("mobile-export-sheet");
      await exportSheet.waitFor({ state: "visible" });
      const encodeBtn = page.getByRole("button", { name: "Unavailable in this build" });
      expect(await encodeBtn.isDisabled()).toBe(true);
      await exportSheet.getByLabel("Target LUFS").fill("-50");
      expect(await exportSheet.getByText(/between -30 and -5/i).isVisible()).toBe(true);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Download JSON backup" }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/\.json$/);
      await page.keyboard.press("Escape");
      await exportSheet.waitFor({ state: "hidden" });
      expect(await exportBtn.evaluate((el) => document.activeElement === el)).toBe(true);

      // Duplicate + Undo real state assertion (via Inspector Undo availability)
      const undoBtn = page.getByTestId("mobile-thumb-dock").getByRole("button", { name: "Undo" });
      await page
        .getByTestId("mobile-clip-action-strip")
        .getByRole("button", { name: "Duplicate" })
        .click();
      await expect.poll(() => undoBtn.isEnabled()).toBe(true);
      await undoBtn.click();
      expect(tracker.errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 60_000);

  it("proves 390x844 AR RTL (+ fallback), 768x1024 tablet & 1280x800 desktop flows", async () => {
    const arCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const arPage = await arCtx.newPage();
    await arPage.addInitScript(() => {
      Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true });
    });
    try {
      await arPage.goto(`${server.origin}/ar/studio`, { waitUntil: "networkidle" });
      await arPage.getByTestId("studio-mobile-shell").waitFor({ state: "visible" });
      await dismissConsentIfVisible(arPage);
      expect(await arPage.locator('html[lang="ar"][dir="rtl"]').count()).toBe(1);
      await arPage.getByTestId("capability-fallback").waitFor({ state: "visible" });
      expect(await axeViolations(arPage), "AR mobile axe").toEqual([]);
      const overflow = await arPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "AR 390x844 overflow").toBeLessThanOrEqual(0);
      await verifyPlayback(arPage, "studio-mobile-shell", "mobile-stage-readout");
      await arPage.getByTestId("open-mobile-inspector").click();
      await arPage.getByTestId("mobile-inspector-sheet").waitFor({ state: "visible" });
      expect(await arPage.getByTestId("mobile-inspector-sheet").textContent()).toContain("نصف");
      await arPage.keyboard.press("Escape");
    } finally {
      await arCtx.close();
    }

    const tabCtx = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
      isMobile: true,
    });
    const tabPage = await tabCtx.newPage();
    try {
      await tabPage.goto(`${server.origin}/en/studio`, { waitUntil: "networkidle" });
      await tabPage.getByTestId("studio-mobile-shell").waitFor({ state: "visible" });
      await dismissConsentIfVisible(tabPage);
      const overflow = await tabPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "768x1024 overflow").toBeLessThanOrEqual(0);
      await verifyPlayback(tabPage, "studio-mobile-shell", "mobile-stage-readout");
    } finally {
      await tabCtx.close();
    }

    const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const deskPage = await deskCtx.newPage();
    try {
      await deskPage.goto(`${server.origin}/en/studio`, { waitUntil: "networkidle" });
      await deskPage.getByTestId("studio-desktop-shell").waitFor({ state: "visible" });
      await dismissConsentIfVisible(deskPage);
      await verifyPlayback(deskPage, "studio-workspace", "timeline-timecode");
    } finally {
      await deskCtx.close();
    }
  }, 60_000);
});
