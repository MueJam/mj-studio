import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";

let server: TestPreviewServer;
let browser: Browser;

describe("T-039 stage playback, Inspector, Extract Audio & 0 re-renders/s in Chromium", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("mounts stage + gizmo canvases, edits Inspector props, extracts audio with Ctrl+Z, and keeps 0 React renders/s during playback", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        window.__cspViolations?.push({
          violatedDirective: event.violatedDirective,
          blockedURI: event.blockedURI,
        });
      });
    });

    const response = await page.goto(`${server.origin}/studio`, { waitUntil: "load" });
    expect(response?.status()).toBe(200);
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);

    // Wait for either the studio stage or the honest capability fallback (headless GPU varies).
    await page.waitForSelector(
      '[data-testid="viewport-canvas"], [data-testid="capability-fallback"]',
      {
        timeout: 15_000,
      },
    );
    const hasFallback = (await page.locator('[data-testid="capability-fallback"]').count()) > 0;
    if (hasFallback) {
      expect(await page.locator('[data-document="studio"]').count()).toBe(1);
      expect(await page.locator('[data-testid="go-billing"]').count()).toBe(1);
      await page.close();
      return;
    }

    await page.waitForSelector('[data-testid="inspector-panel"]');
    expect(await page.locator('[data-testid="viewport-gizmo-canvas"]').count()).toBe(1);

    // Right-click the default Main video clip on the timeline canvas and choose Extract Audio.
    const tlCanvas = page.locator('[data-testid="timeline-canvas"]');
    await tlCanvas.waitFor();
    const box = await tlCanvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const beforeClips = Number(
      await page.locator('[data-testid="timeline-panel"]').getAttribute("data-clip-count"),
    );
    await page.mouse.click(box.x + 80, box.y + 24 + 36 + 24, { button: "right" });
    await page.waitForSelector('[data-testid="timeline-context-menu"]');
    await page.locator('[data-testid="ctx-extract-audio"]').click();
    await page.waitForFunction(
      (prev) =>
        Number(
          document.querySelector('[data-testid="timeline-panel"]')?.getAttribute("data-clip-count"),
        ) > prev,
      beforeClips,
    );
    await page.locator('[data-testid="timeline-undo"]').click();
    await page.waitForFunction(
      (expected) =>
        Number(
          document.querySelector('[data-testid="timeline-panel"]')?.getAttribute("data-clip-count"),
        ) === expected,
      beforeClips,
    );

    // Confirm 0 React re-renders/s during playback.
    await page.locator('[data-testid="transport-play"]').click();
    await page.waitForTimeout(150);
    const countBefore = await page
      .locator('[data-testid="studio-workspace"]')
      .getAttribute("data-render-count");
    await page.waitForTimeout(1_000);
    const countAfter = await page
      .locator('[data-testid="studio-workspace"]')
      .getAttribute("data-render-count");
    expect(countAfter).toBe(countBefore);
    await page.locator('[data-testid="transport-play"]').click();

    const violations = await page.evaluate(() => window.__cspViolations ?? []);
    expect(violations).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
