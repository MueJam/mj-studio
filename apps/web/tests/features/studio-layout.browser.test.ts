import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";

let server: TestPreviewServer;
let browser: Browser;

async function openStudio(page: Page): Promise<void> {
  await page.goto(`${server.origin}/studio/workspace`, { waitUntil: "load" });
  await page.getByTestId("studio-workspace").waitFor();
  await page.waitForSelector('[data-testid="timeline-panel"]');
}

async function waitDrawerInside(page: Page, selector: string): Promise<void> {
  await page.waitForFunction(
    (target) => {
      const element = document.querySelector<HTMLElement>(target);
      if (element === null) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0.9 &&
        rect.x >= -1 &&
        rect.right <= window.innerWidth + 1
      );
    },
    selector,
    { timeout: 5_000 },
  );
}

async function expectDrawerInside(page: Page, selector: string, viewportWidth: number) {
  await waitDrawerInside(page, selector);
  const box = await page.locator(selector).boundingBox();
  expect(box).not.toBeNull();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(-0.5);
  expect((box?.x ?? 9999) + (box?.width ?? 0)).toBeLessThanOrEqual(viewportWidth + 0.5);
}

async function waitDrawerClosed(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document.querySelector(".studio__workspace")?.getAttribute("data-drawer-open") === "false",
  );
}

describe("Studio full-viewport shell and responsive drawers", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("fills the real viewport without mock-up chrome at 1440x900 and exposes a taller timeline", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openStudio(page);
    const metrics = await page.evaluate(() => {
      const box = (selector: string) => {
        const node = document.querySelector<HTMLElement>(selector);
        if (node === null) return null;
        const rect = node.getBoundingClientRect();
        return {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          visible: getComputedStyle(node).visibility !== "hidden",
        };
      };
      return {
        viewport: { width: innerWidth, height: innerHeight },
        scroll: {
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        },
        window: box(".studio__window"),
        chromeCount: document.querySelectorAll(".studio-chrome, .studio-rail__brand img").length,
        rail: box(".studio-rail"),
        library: box(".studio__library-col"),
        stage: box(".studio__stage-col"),
        frame: box(".studio__ratio"),
        inspector: box(".studio__inspector-col"),
        timeline: box(".studio__timeline-col"),
        timelineCanvas: box('[data-testid="timeline-canvas"]'),
        theme: document.querySelector<HTMLElement>('[data-testid="studio-workspace"]')?.dataset
          .theme,
      };
    });
    expect(metrics.window).toMatchObject({ x: 0, y: 0, width: 1440, height: 900 });
    expect(metrics.chromeCount).toBe(0);
    expect(metrics.scroll).toEqual(metrics.viewport);
    expect(metrics.theme).toBe("light");
    expect(metrics.rail).not.toBeNull();
    for (const key of ["library", "stage", "inspector", "timeline"] as const) {
      const region = metrics[key];
      expect(region, key).not.toBeNull();
      if (region === null) continue;
      expect(region.visible, key).toBe(true);
      expect(region.x, key).toBeGreaterThanOrEqual(0);
      expect(region.y, key).toBeGreaterThanOrEqual(0);
      expect(region.x + region.width, key).toBeLessThanOrEqual(1440);
      expect(region.y + region.height, key).toBeLessThanOrEqual(900);
    }
    // Timeline is now a primary editing surface: >= 17rem tall with 60px Main rows.
    expect(metrics.timeline?.height ?? 0).toBeGreaterThanOrEqual(272);
    expect(metrics.timelineCanvas?.height ?? 0).toBeGreaterThanOrEqual(206);
    expect(metrics.frame?.width).toBeGreaterThan(400);
    // Frame ratio matches backing canvas (1280x720 = 16:9) so preview never distorts.
    expect((metrics.frame?.width ?? 0) / (metrics.frame?.height ?? 1)).toBeCloseTo(16 / 9, 2);
    await page.close();
  }, 60_000);

  it("keeps library and inspector reachable as overlay drawers on tablet widths", async () => {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    await openStudio(page);
    expect(await page.locator(".studio__library-col").isVisible()).toBe(false);
    await page.getByTestId("toggle-library").click();
    await expectDrawerInside(page, ".studio__library-col", 1024);
    await page.getByRole("button", { name: "Close library panel" }).click();
    await waitDrawerClosed(page);
    await page.getByTestId("toggle-inspector").click();
    await expectDrawerInside(page, ".studio__inspector-col", 1024);
    await page.getByTestId("inspector-tab-canvas").click();
    await page.keyboard.press("Escape");
    await waitDrawerClosed(page);
    await page.close();
  }, 60_000);

  it("keeps drawers and controls inside the viewport as mobile sheets", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await openStudio(page);
    const mobileLayout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      transport: document.querySelector('[data-testid="transport-play"]')?.getBoundingClientRect()
        .bottom,
      rail: document.querySelector(".studio-rail")?.getBoundingClientRect().bottom,
    }));
    expect(mobileLayout.scrollWidth).toBe(390);
    expect(mobileLayout.scrollHeight).toBe(844);
    expect(mobileLayout.transport ?? 9999).toBeLessThanOrEqual(844);
    expect(mobileLayout.rail ?? 0).toBeLessThanOrEqual(844);
    await page.getByTestId("toggle-library").click();
    await expectDrawerInside(page, ".studio__library-col", 390);
    await page.getByRole("button", { name: "Close library panel" }).click();
    await page.getByTestId("toggle-inspector").click();
    await expectDrawerInside(page, ".studio__inspector-col", 390);
    await page.close();
  }, 60_000);
});
