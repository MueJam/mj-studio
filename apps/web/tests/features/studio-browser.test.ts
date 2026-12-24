import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";

interface CspViolation {
  readonly violatedDirective: string;
  readonly blockedURI: string;
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
  }
}

let server: TestPreviewServer;
let browser: Browser;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });
  return errors;
}

describe("Studio UI shell & Canvas Timeline (real Chromium + SAB Atomics)", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("proves non-vacuous render count, 0 React re-renders/s during SAB playback, CSP cleanliness, and keyboard a11y", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        window.__cspViolations?.push({
          violatedDirective: event.violatedDirective,
          blockedURI: event.blockedURI,
        });
      });
    });

    await page.goto(`${server.origin}/studio/workspace`, { waitUntil: "load" });
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    expect(await page.locator('main[data-document="studio"]').count()).toBe(1);

    const workspace = page.getByTestId("studio-workspace");
    const viewportCanvas = page.getByTestId("viewport-canvas");
    const timelineCanvas = page.getByTestId("timeline-canvas");
    const timecode = page.getByTestId("timeline-timecode");

    const tlBox = await timelineCanvas.boundingBox();
    const vpBox = await viewportCanvas.boundingBox();
    expect(tlBox?.width ?? 0).toBeGreaterThan(200);
    expect(tlBox?.height ?? 0).toBeGreaterThan(80);
    expect(vpBox?.width ?? 0).toBeGreaterThan(200);

    // 1. Non-vacuous check: real UI mutations MUST increment data-render-count.
    const countBefore = Number(await workspace.getAttribute("data-render-count"));
    await page.getByTestId("inspector-tab-canvas").click();
    expect(await page.getByTestId("inspector-tab-canvas").getAttribute("aria-selected")).toBe(
      "true",
    );
    await page.getByTestId("aspect-9:16").click();
    expect(await page.getByTestId("viewport-frame").getAttribute("data-aspect")).toBe("9:16");
    const portraitBacking = await viewportCanvas.evaluate((el) => ({
      width: (el as HTMLCanvasElement).width,
      height: (el as HTMLCanvasElement).height,
    }));
    expect(portraitBacking).toEqual({ width: 720, height: 1280 });
    await page.getByTestId("aspect-16:9").click();
    await page.getByTestId("quality-1080p").click();
    const hdBacking = await viewportCanvas.evaluate((el) => ({
      width: (el as HTMLCanvasElement).width,
      height: (el as HTMLCanvasElement).height,
    }));
    expect(hdBacking).toEqual({ width: 1920, height: 1080 });
    expect(await page.getByTestId("preview-size-readout").textContent()).toContain("1920 × 1080");
    const countAfterAspect = Number(await workspace.getAttribute("data-render-count"));
    expect(countAfterAspect).toBeGreaterThan(countBefore);

    const transcriptTab = page.getByTestId("bin-tab-transcript");
    const mediaTab = page.getByTestId("bin-tab-media");
    await transcriptTab.click();
    expect(await transcriptTab.getAttribute("aria-selected")).toBe("true");
    expect(await transcriptTab.getAttribute("aria-pressed")).toBeNull();
    const activeTabBg = await transcriptTab.evaluate((el) => getComputedStyle(el).backgroundColor);
    const inactiveTabBg = await mediaTab.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(activeTabBg).not.toBe(inactiveTabBg);
    await page.keyboard.press("ArrowRight");
    expect(await page.getByTestId("bin-tab-recipes").getAttribute("aria-selected")).toBe("true");
    expect(
      await page.getByRole("tabpanel", { name: "Recipes" }).getAttribute("aria-labelledby"),
    ).toBe("bin-tab-recipes");
    const countAfterTab = Number(await workspace.getAttribute("data-render-count"));
    expect(countAfterTab).toBeGreaterThan(countAfterAspect);

    // Neo-Cairo Paper/Iris is the default; the toggle switches to the optional dark scope.
    expect(await workspace.getAttribute("data-theme")).toBe("light");
    await page.getByTestId("theme-toggle").click();
    expect(await workspace.getAttribute("data-theme")).toBe("dark");
    const baselinePlaybackCount = Number(await workspace.getAttribute("data-render-count"));

    // 2. Start real SAB Atomics playback, let the single discrete "Playing" announcement
    //    render settle, then drive 60+ frames (~1.2s) -> canvas & timecode update while
    //    StudioWorkspace data-render-count stays STRICTLY UNCHANGED (+0 re-renders/s).
    await page.getByTestId("transport-play").click();
    await page.waitForTimeout(100);
    const playingSettleCount = Number(await workspace.getAttribute("data-render-count"));
    expect(playingSettleCount).toBe(baselinePlaybackCount + 1);

    const beforeTimecode = await timecode.textContent();
    const beforeDataUrl = await timelineCanvas.evaluate((el) =>
      (el as HTMLCanvasElement).toDataURL(),
    );

    await page.waitForTimeout(1_200);

    const afterTimecode = await timecode.textContent();
    const afterDataUrl = await timelineCanvas.evaluate((el) =>
      (el as HTMLCanvasElement).toDataURL(),
    );
    const afterPlaybackCount = Number(await workspace.getAttribute("data-render-count"));

    expect(afterTimecode).not.toBe(beforeTimecode);
    expect(afterDataUrl).not.toBe(beforeDataUrl);
    expect(afterPlaybackCount).toBe(playingSettleCount);

    // Keyboard shortcut L steps forward cleanly (syncs aria-valuenow; <= 1 LiveRegion render).
    const beforeStepAria = Number(await timelineCanvas.getAttribute("aria-valuenow"));
    await page.keyboard.press("l");
    await page.waitForTimeout(100);
    expect(await timecode.textContent()).not.toBe(afterTimecode);
    expect(Number(await timelineCanvas.getAttribute("aria-valuenow"))).toBeGreaterThan(
      beforeStepAria,
    );
    const afterStepCount = Number(await workspace.getAttribute("data-render-count"));
    expect(afterStepCount).toBeLessThanOrEqual(playingSettleCount + 1);

    // Keyboard shortcut K pauses and keeps transport button UI state synced.
    await page.keyboard.press("k");
    await page.waitForTimeout(50);
    expect(await page.getByTestId("transport-play").getAttribute("aria-pressed")).toBe("false");
    expect(await page.getByTestId("transport-play").getAttribute("aria-label")).toBe(
      "Start playback",
    );
    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(errors).toEqual([]);

    // Confirm T-029 hard navigation to /billing remains intact.
    await page.getByTestId("go-billing").click();
    await page.waitForURL((url) => url.pathname === "/billing");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);

    await page.close();
  }, 60_000);
});
