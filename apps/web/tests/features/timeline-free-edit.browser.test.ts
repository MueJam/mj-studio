import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";
import {
  openTimelineMenu,
  selectMirrorClip,
  waitClipCount,
  waitClipText,
  watchErrors,
} from "./timeline-browser-helpers";

let server: TestPreviewServer;
let browser: Browser;

async function openStudioPage() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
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
  await waitClipCount(page, 5);
  return { page, errors };
}

describe("Video 1 (Main) free mouse editing", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("drags a Video 1 clip freely leaving a gap and keeps that gap when cut", async () => {
    const { page, errors } = await openStudioPage();
    await openTimelineMenu(page);
    await page.getByTestId("timeline-zoom-48").click();
    const canvas = page.getByTestId("timeline-canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const yMain = box.y + 24 + 44 + 30;
    // Grab clip-broll at 6s + 1s offset and drag it to 9s (free space after intro 0-6s).
    await page.mouse.move(box.x + 6 * 48 + 48, yMain);
    await page.mouse.down();
    await page.mouse.move(box.x + 9 * 48 + 48, yMain, { steps: 6 });
    await page.mouse.up();
    await waitClipText(page, "clip-broll", "00:00:09:00");
    await page.waitForFunction(
      () =>
        Array.from(
          document.querySelectorAll('[data-testid="timeline-mirror"] [data-clip-id]'),
        ).some((node) => (node.textContent ?? "").includes("Gap · 00:00:06:00–00:00:09:00")),
      undefined,
      { timeout: 10_000 },
    );
    // Cutting intro leaves its 0-6s gap instead of shifting broll left.
    await selectMirrorClip(page, "clip-intro");
    await openTimelineMenu(page);
    await page.getByTestId("timeline-cut").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-intro"]') ===
          null &&
        Array.from(
          document.querySelectorAll('[data-testid="timeline-mirror"] [data-clip-id]'),
        ).some((node) => (node.textContent ?? "").includes("Gap · 00:00:00:00–00:00:06:00")),
      undefined,
      { timeout: 10_000 },
    );
    await waitClipText(page, "clip-broll", "00:00:09:00");
    expect(await page.evaluate(() => window.location.pathname)).toBe("/studio/workspace");
    expect(errors).toEqual([]);
    await page.close();
  }, 90_000);

  it("drags a Video 1 clip down onto a Video 2 overlay track without rippling other Main clips", async () => {
    const { page, errors } = await openStudioPage();
    const canvas = page.getByTestId("timeline-canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const yOverlay = box.y + 24 + 22;
    const yMain = box.y + 24 + 44 + 30;
    await page.mouse.move(box.x + 6 * 96 + 60, yMain);
    await page.mouse.down();
    // Grab offset stays 60px, so dropping at (4s * 96 + 60) requests start = 4s on Video 2.
    await page.mouse.move(box.x + 4 * 96 + 56, yOverlay, { steps: 6 });
    await page.mouse.move(box.x + 4 * 96 + 60, yOverlay, { steps: 2 });
    await page.mouse.up();
    await waitClipText(page, "clip-broll", "00:00:04:00");
    await page.waitForFunction(
      () =>
        document.querySelector(
          '[data-testid="timeline-mirror"] [data-track-kind="overlay"] [data-clip-id="clip-broll"]',
        ) !== null,
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForFunction(
      () =>
        document.querySelector(
          '[data-testid="timeline-mirror"] [data-track-kind="overlay"] [data-clip-id="clip-ovl"]',
        ) !== null,
      undefined,
      { timeout: 10_000 },
    );
    await waitClipText(page, "clip-intro", "00:00:00:00");
    await page.waitForFunction(
      () =>
        document.querySelector(
          '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id="clip-broll"]',
        ) === null &&
        document.querySelectorAll(
          '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
        ).length === 1,
      undefined,
      { timeout: 10_000 },
    );
    expect(errors).toEqual([]);
    await page.close();
  }, 90_000);
});
