import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";
import { selectMirrorClip, watchErrors } from "./timeline-browser-helpers";

const VIDEO_PATH = resolve(import.meta.dirname, "../../public/assets/video/bloom.webm");

let server: TestPreviewServer;
let browser: Browser;

async function openEditor(): Promise<{ readonly page: Page; readonly errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = watchErrors(page);
  await page.goto(`${server.origin}/studio/workspace`, { waitUntil: "load" });
  await page.getByTestId("timeline-panel").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="timeline-panel"]')?.getAttribute("data-kernel-kind") ===
      "wasm",
    undefined,
    { timeout: 20_000 },
  );
  return { page, errors };
}

describe("Timeline comfort: resizable height, pointer zoom, live scrub preview & real filmstrip", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("resizes the timeline with the pointer splitter and keyboard", async () => {
    const { page, errors } = await openEditor();
    const workspace = page.locator(".studio__workspace");
    const timeline = page.getByTestId("timeline-panel");
    expect(await workspace.getAttribute("data-timeline-size")).toBe("comfort");
    const comfortBox = await timeline.boundingBox();
    expect(comfortBox?.height ?? 0).toBeGreaterThanOrEqual(320);

    const resizer = page.getByTestId("timeline-resizer");
    const grip = await resizer.boundingBox();
    expect(grip).not.toBeNull();
    if (grip === null) return;
    const centerX = grip.x + grip.width / 2;
    const centerY = grip.y + grip.height / 2;
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    await page.mouse.move(centerX, centerY - 140, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        document.querySelector(".studio__workspace")?.getAttribute("data-timeline-size") === "tall",
    );
    const tallBox = await timeline.boundingBox();
    expect(tallBox?.height ?? 0).toBeGreaterThan(comfortBox?.height ?? 0);

    const tallGrip = await resizer.boundingBox();
    if (tallGrip === null) return;
    await page.mouse.move(tallGrip.x + tallGrip.width / 2, tallGrip.y + tallGrip.height / 2);
    await page.mouse.down();
    await page.mouse.move(tallGrip.x + tallGrip.width / 2, tallGrip.y + 200, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        document.querySelector(".studio__workspace")?.getAttribute("data-timeline-size") ===
        "compact",
    );
    const compactBox = await timeline.boundingBox();
    expect(compactBox?.height ?? 9999).toBeLessThan(tallBox?.height ?? 0);

    await resizer.focus();
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(
      () =>
        document.querySelector(".studio__workspace")?.getAttribute("data-timeline-size") ===
        "comfort",
    );
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("zooms with Ctrl+wheel around the pointer, slider keys, and live-scrubs real video frames", async () => {
    const { page, errors } = await openEditor();
    await page.getByTestId("media-import-input").setInputFiles(VIDEO_PATH);
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="studio-workspace"]')
          ?.getAttribute("data-media-count") === "4",
      undefined,
      { timeout: 30_000 },
    );
    await page.getByTestId("timeline-more").click();
    await page.getByTestId("timeline-zoom-48").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-canvas"]')?.getAttribute("data-zoom") ===
        "48",
    );
    await page.waitForTimeout(2_200);
    const canvas = page.getByTestId("timeline-canvas");
    const bloomClipId = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
        ),
      );
      return nodes.find((node) => (node.textContent ?? "").includes("bloom"))?.dataset.clipId ?? "";
    });
    expect(bloomClipId.length).toBeGreaterThan(0);
    await selectMirrorClip(page, bloomClipId);
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;

    // Seek into the imported clip and drag the ruler: preview canvas must change while scrubbing.
    await page.mouse.click(box.x + 13 * 48, box.y + 12);
    await page.waitForTimeout(700);
    const readAt13 = await page.getByTestId("stage-sync-readout").textContent();
    expect(readAt13 ?? "").toContain("00:00:13:00");
    const frameHash = async (): Promise<string> =>
      page.evaluate(() => {
        const canvasEl = document.querySelector<HTMLCanvasElement>(
          '[data-testid="viewport-canvas"]',
        );
        return canvasEl === null ? "" : canvasEl.toDataURL().slice(-96);
      });
    const beforeScrub = await frameHash();
    await page.mouse.move(box.x + 13 * 48, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 14 * 48, box.y + 12, { steps: 5 });
    await page.waitForTimeout(200);
    const duringScrub = await frameHash();
    await page.mouse.move(box.x + 15.2 * 48, box.y + 12, { steps: 5 });
    await page.waitForTimeout(700);
    const afterScrub = await frameHash();
    await page.mouse.up();
    expect(afterScrub).not.toBe(beforeScrub);
    expect(duringScrub).not.toBe(beforeScrub);
    expect(await page.getByTestId("stage-sync-readout").textContent()).toContain("00:00:15:06");

    // Ctrl+wheel zooms in around the pointer: re-clicking the same pixel lands on the same time.
    const anchorX = 4 * 48;
    await page.mouse.click(box.x + anchorX, box.y + 12);
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-timecode"]')?.textContent === "00:00:04:00",
      undefined,
      { timeout: 5_000 },
    );
    await page.mouse.move(box.x + anchorX, box.y + 40);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -260);
    await page.mouse.wheel(0, -220);
    await page.keyboard.up("Control");
    await page.waitForFunction(
      () =>
        Number(
          document.querySelector('[data-testid="timeline-canvas"]')?.getAttribute("data-zoom") ?? 0,
        ) > 60,
      undefined,
      { timeout: 5_000 },
    );
    const zoomed = Number(await canvas.getAttribute("data-zoom"));
    expect(zoomed).toBeGreaterThan(48);
    await page.mouse.click(box.x + anchorX, box.y + 12);
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-timecode"]')?.textContent === "00:00:04:00",
      undefined,
      { timeout: 5_000 },
    );

    // Keyboard slider step also changes zoom (continuous, not only presets).
    const slider = page.getByTestId("timeline-zoom-slider");
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      (previous) =>
        Number(
          document.querySelector('[data-testid="timeline-canvas"]')?.getAttribute("data-zoom"),
        ) > previous,
      zoomed,
      { timeout: 5_000 },
    );
    expect(errors).toEqual([]);
    await page.close();
  }, 90_000);
});
