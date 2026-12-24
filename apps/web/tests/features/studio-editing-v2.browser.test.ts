import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";
import {
  openTimelineMenu,
  selectMirrorClip,
  waitClipCount,
  watchErrors,
} from "./timeline-browser-helpers";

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

async function openEditor(): Promise<{ readonly page: Page; readonly errors: string[] }> {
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

describe("Studio editing: stacked audio, free cross-track video moves, context menu & merge", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("stacks an audio clip over another at the playhead and resizes/moves it freely with the mouse", async () => {
    const { page, errors } = await openEditor();
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        window.__cspViolations?.push({
          violatedDirective: event.violatedDirective,
          blockedURI: event.blockedURI,
        });
      });
    });
    await openTimelineMenu(page);
    await page.getByTestId("timeline-zoom-48").click();
    const canvas = page.getByTestId("timeline-canvas");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-canvas"]')?.getAttribute("data-zoom") ===
        "48",
    );
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;

    // Seek to 3s, then add Ambient Bed from the library: it lands at 3s on the Audio track.
    await page.mouse.click(box.x + 3 * 48, box.y + 12);
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-timecode"]')?.textContent === "00:00:03:00",
      undefined,
      { timeout: 5_000 },
    );
    await page.locator('.studio-media-item[data-media-id="clip-music"]').hover();
    await page.getByRole("button", { name: "Add Ambient Bed to timeline" }).click();
    await waitClipCount(page, 6);
    await page.waitForFunction(
      () =>
        (
          document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-music-clip"]')
            ?.textContent ?? ""
        ).includes("00:00:03:00–00:00:14:00"),
      undefined,
      { timeout: 10_000 },
    );
    expect(
      await page
        .locator('[data-testid="timeline-mirror"] [data-track-kind="audio"] [data-clip-id]')
        .count(),
    ).toBe(2);

    // Trim the stacked clip's right edge from 14s to 8s while it overlaps the ambient bed.
    const yAudio = box.y + 24 + 44 + 60 + 22;
    await selectMirrorClip(page, "clip-music-clip");
    await page.mouse.move(box.x + 14 * 48 - 2, yAudio);
    await page.mouse.down();
    await page.mouse.move(box.x + 8 * 48, yAudio, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        (
          document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-music-clip"]')
            ?.textContent ?? ""
        ).includes("00:00:03:00–00:00:08:00"),
      undefined,
      { timeout: 10_000 },
    );

    // Slide the resized audio clip from 3s to 1s — overlapping the original 0–11s bed.
    await page.mouse.move(box.x + 4 * 48, yAudio);
    await page.mouse.down();
    await page.mouse.move(box.x + 2 * 48, yAudio, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        (
          document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-music-clip"]')
            ?.textContent ?? ""
        ).includes("00:00:01:00–00:00:06:00"),
      undefined,
      { timeout: 10_000 },
    );
    expect(
      await page
        .locator('[data-testid="timeline-mirror"] [data-track-kind="audio"] [data-clip-id]')
        .count(),
    ).toBe(2);

    // One-click stacked audio track; every layer gets a numbered name.
    await page.getByTestId("timeline-add-audio-quick").click();
    await page.getByTestId("track-header-trk-audio-1").waitFor({ timeout: 10_000 });
    const layerNames = await page
      .locator('[data-testid="timeline-track-headers"] [data-track-id] .studio-tl-header__name')
      .allTextContents();
    expect(layerNames).toEqual(["Video 2", "Video 1", "Audio 1", "Audio 2", "Captions 1"]);
    // Mouse-drag the new Audio 2 grip onto Audio 1 to reorder layers.
    await page
      .getByTestId("track-drag-trk-audio-1")
      .dragTo(page.getByTestId("track-header-trk-audio"));
    await page.waitForFunction(
      () =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            '[data-testid="timeline-track-headers"] [data-track-id]',
          ),
        )
          .map((node) => node.dataset.trackId)
          .join(",") === "trk-overlay,trk-main,trk-audio-1,trk-audio,trk-caption",
      undefined,
      { timeout: 10_000 },
    );
    const reorderedNames = await page
      .locator('[data-testid="timeline-track-headers"] [data-track-id] .studio-tl-header__name')
      .allTextContents();
    // Numbered lane labels stay sequential top-to-bottom after the mouse drag.
    expect(reorderedNames).toEqual(["Video 2", "Video 1", "Audio 1", "Audio 2", "Captions 1"]);
    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 90_000);

  it("drags video clips between Main and overlay lanes, closes context menus on outside click, and merges split clips", async () => {
    const { page, errors } = await openEditor();
    const canvas = page.getByTestId("timeline-canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const yOverlay = box.y + 24 + 22;
    const yMain = box.y + 24 + 44 + 30;

    // Context menu floats fully inside the viewport and closes on outside pointerdown.
    await page.mouse.click(box.x + 96, yMain, { button: "right" });
    await page.getByTestId("timeline-context-menu").waitFor();
    const menuBox = await page.getByTestId("timeline-context-menu").boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((menuBox?.y ?? 9999) + (menuBox?.height ?? 0)).toBeLessThanOrEqual(900);
    expect(await page.getByTestId("ctx-merge").isVisible()).toBe(true);
    expect(await page.getByTestId("ctx-close").isVisible()).toBe(true);
    await page.mouse.click(320, 160);
    await page.waitForFunction(
      () => document.querySelector('[data-testid="timeline-context-menu"]') === null,
    );

    // Overlay -> Main: clip-ovl lands at the next free Main slot (11s) and leaves the overlay.
    await page.mouse.move(box.x + 2 * 96, yOverlay);
    await page.mouse.down();
    await page.mouse.move(box.x + 7 * 96, yMain, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      () => {
        const node = document.querySelector(
          '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id="clip-ovl"]',
        );
        return (node?.textContent ?? "").includes("00:00:11:00–00:00:14:00");
      },
      undefined,
      { timeout: 10_000 },
    );
    expect(
      await page
        .locator(
          '[data-testid="timeline-mirror"] [data-track-kind="overlay"] [data-clip-id="clip-ovl"]',
        )
        .count(),
    ).toBe(0);
    await page.getByTestId("timeline-undo").click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '[data-testid="timeline-mirror"] [data-track-kind="overlay"] [data-clip-id="clip-ovl"]',
        ) !== null,
      undefined,
      { timeout: 10_000 },
    );

    // Main -> overlay: clip-broll lands at 2s overlapping clip-ovl (1–4s) on the same lane.
    await page.mouse.move(box.x + 7 * 96, yMain);
    await page.mouse.down();
    await page.mouse.move(box.x + 3 * 96, yOverlay, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      () => {
        const node = document.querySelector(
          '[data-testid="timeline-mirror"] [data-track-kind="overlay"] [data-clip-id="clip-broll"]',
        );
        return (node?.textContent ?? "").includes("00:00:02:00–00:00:07:00");
      },
      undefined,
      { timeout: 10_000 },
    );
    expect(
      await page
        .locator('[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]')
        .count(),
    ).toBe(1);
    await page.getByTestId("timeline-undo").click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id="clip-broll"]',
        ) !== null,
      undefined,
      { timeout: 10_000 },
    );

    // Split clip-broll at 8s and merge the continuous halves back into one clip.
    await selectMirrorClip(page, "clip-broll");
    await page.mouse.click(box.x + 8 * 96, box.y + 12);
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-timecode"]')?.textContent === "00:00:08:00",
      undefined,
      { timeout: 5_000 },
    );
    await page.getByTestId("timeline-split").click();
    await waitClipCount(page, 6);
    await openTimelineMenu(page);
    await page.getByTestId("timeline-merge-next").click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '[data-testid="timeline-mirror"] [data-clip-id="clip-broll-right"]',
        ) === null &&
        (
          document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-broll"]')
            ?.textContent ?? ""
        ).includes("00:00:06:00–00:00:11:00"),
      undefined,
      { timeout: 10_000 },
    );
    await waitClipCount(page, 5);
    expect(errors).toEqual([]);
    await page.close();
  }, 90_000);
});
