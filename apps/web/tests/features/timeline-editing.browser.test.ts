import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";
import {
  openTimelineMenu,
  openTimelineStudio,
  selectMirrorClip,
  waitClipCount,
  waitClipText,
} from "./timeline-browser-helpers";

let server: TestPreviewServer;
let browser: Browser;

describe("T-038 interactive canvas timeline, kernel ops & CSP-safe headers", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("edits clips via canvas drag, keyboard nudge, toolbar ops, tracks and bookmarks without inline styles", async () => {
    const { page, errors, canvas, mirror, panel } = await openTimelineStudio(
      browser,
      server.origin,
    );

    // Geometry: DOM track headers use static CSS heights matching timeline-geometry.ts.
    const geometry = await page.evaluate(() => {
      const headers = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="timeline-track-headers"] [data-track-kind]',
        ),
      ).map((node) => ({
        kind: node.dataset.trackKind ?? "",
        height: node.offsetHeight,
      }));
      const spacer = document.querySelector<HTMLElement>(".studio-tl-ruler-spacer");
      const timelineInline = document.querySelectorAll(
        '[data-testid="timeline-panel"] [style]',
      ).length;
      const canvasStyle = document
        .querySelector<HTMLElement>('[data-testid="timeline-canvas"]')
        ?.getAttribute("style");
      const canvasBox = document
        .querySelector<HTMLElement>('[data-testid="timeline-canvas"]')
        ?.getBoundingClientRect();
      return {
        headers,
        spacerHeight: spacer?.offsetHeight ?? 0,
        timelineInline,
        canvasStyle,
        canvasWidth: canvasBox?.width ?? 0,
        canvasHeight: canvasBox?.height ?? 0,
      };
    });
    expect(geometry.headers).toEqual([
      { kind: "overlay", height: 44 },
      { kind: "main", height: 60 },
      { kind: "audio", height: 44 },
      { kind: "caption", height: 34 },
    ]);
    expect(geometry.spacerHeight).toBe(24);
    expect(geometry.timelineInline).toBe(0);
    expect(geometry.canvasStyle).toBeNull();
    expect(geometry.canvasWidth).toBeGreaterThan(240);
    // Sub-pixel grid rounding may add <0.5px to the rendered canvas box.
    expect(Math.abs(geometry.canvasHeight - 206)).toBeLessThan(0.5);

    // Canvas pointer drag moves the selected overlay clip from 1s to 2s (no inline styles/CSP issues).
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const yOverlay = box.y + 24 + 22;
    await page.mouse.move(box.x + 136, yOverlay);
    await page.mouse.down();
    await page.mouse.move(box.x + 184, yOverlay, { steps: 4 });
    await page.mouse.move(box.x + 232, yOverlay, { steps: 4 });
    await page.mouse.up();
    await waitClipText(page, "clip-ovl", "00:00:02:00");
    expect(await mirror.getAttribute("data-selected-clip-id")).toBe("clip-ovl");
    expect(Number(await panel.getAttribute("data-timeline-rev"))).toBeGreaterThanOrEqual(1);
    expect(await page.getByTestId("timeline-undo").isEnabled()).toBe(true);

    // Guard 4: Alt+Arrow nudges selected clip; bare Arrow keeps stepping the playhead.
    await canvas.focus();
    await page.keyboard.press("Alt+ArrowRight");
    await waitClipText(page, "clip-ovl", "00:00:02:01");
    const clipBeforeArrow = await page
      .locator('[data-testid="timeline-mirror"] [data-clip-id="clip-ovl"]')
      .textContent();
    const timecodeBefore = await page.getByTestId("timeline-timecode").textContent();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(120);
    const timecodeAfter = await page.getByTestId("timeline-timecode").textContent();
    expect(timecodeAfter).not.toBe(timecodeBefore);
    expect(
      await page.locator('[data-testid="timeline-mirror"] [data-clip-id="clip-ovl"]').textContent(),
    ).toBe(clipBeforeArrow);

    // Click ruler to seek to 3s, select overlay clip, split via toolbar, then undo/redo.
    const rulerBox = await canvas.boundingBox();
    expect(rulerBox).not.toBeNull();
    if (rulerBox === null) return;
    await page.mouse.move(rulerBox.x + 96, rulerBox.y + 12);
    await page.mouse.down();
    await page.mouse.move(rulerBox.x + 192, rulerBox.y + 12, { steps: 4 });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-timecode"]')?.textContent === "00:00:02:00",
      undefined,
      { timeout: 5_000 },
    );
    await page.mouse.move(rulerBox.x + 288, rulerBox.y + 12, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-timecode"]')?.textContent === "00:00:03:00",
      undefined,
      { timeout: 5_000 },
    );
    await selectMirrorClip(page, "clip-ovl");
    await page.getByTestId("timeline-split").click();
    await waitClipCount(page, 6);
    await page.waitForFunction(
      () =>
        (
          document
            .querySelector('[data-testid="timeline-mirror"]')
            ?.getAttribute("data-selected-clip-id") ?? ""
        ).startsWith("clip-ovl-right"),
      undefined,
      { timeout: 10_000 },
    );
    await page.getByTestId("timeline-undo").click();
    await waitClipCount(page, 5);
    await page.getByTestId("timeline-redo").click();
    await waitClipCount(page, 6);

    // Duplicate, copy, paste, cut and paste again (secondary actions live in the More menu).
    await selectMirrorClip(page, "clip-ovl");
    await openTimelineMenu(page);
    await page.getByTestId("timeline-duplicate").click();
    await waitClipCount(page, 7);
    const duplicateId = await mirror.getAttribute("data-selected-clip-id");
    expect(duplicateId ?? "").toContain("clip-ovl-copy");
    await openTimelineMenu(page);
    await page.getByTestId("timeline-copy").click();
    await openTimelineMenu(page);
    await page.getByTestId("timeline-paste").click();
    await waitClipCount(page, 8);
    await openTimelineMenu(page);
    await page.getByTestId("timeline-cut").click();
    await waitClipCount(page, 7);
    await openTimelineMenu(page);
    await page.getByTestId("timeline-paste").click();
    await waitClipCount(page, 8);

    // Lift main clip to gap, undo, then delete a main clip (ripple close — no gap left behind).
    await selectMirrorClip(page, "clip-broll");
    await openTimelineMenu(page);
    await page.getByTestId("timeline-lift").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-broll"]') ===
          null &&
        Array.from(
          document.querySelectorAll('[data-testid="timeline-mirror"] [data-clip-id]'),
        ).some((node) => (node.textContent ?? "").includes("Gap")),
      undefined,
      { timeout: 10_000 },
    );
    await page.getByTestId("timeline-undo").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-broll"]') !==
        null,
      undefined,
      { timeout: 10_000 },
    );
    await selectMirrorClip(page, "clip-broll");
    await page.getByTestId("timeline-delete").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-broll"]') ===
          null &&
        !Array.from(
          document.querySelectorAll(
            '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
          ),
        ).some((node) => (node.textContent ?? "").includes("Gap")),
      undefined,
      { timeout: 10_000 },
    );
    await waitClipCount(page, 7);
    await page.getByTestId("timeline-undo").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-broll"]') !==
          null &&
        !Array.from(
          document.querySelectorAll(
            '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
          ),
        ).some((node) => (node.textContent ?? "").includes("Gap")),
      undefined,
      { timeout: 10_000 },
    );
    await waitClipCount(page, 8);

    // Lift -> gap -> select gap -> Delete closes and removes it; undo restores the clip.
    await selectMirrorClip(page, "clip-broll");
    await openTimelineMenu(page);
    await page.getByTestId("timeline-lift").click();
    await page.waitForFunction(
      () =>
        Array.from(
          document.querySelectorAll(
            '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
          ),
        ).some((node) => (node.textContent ?? "").includes("Gap")),
      undefined,
      { timeout: 10_000 },
    );
    const gapId = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
        ),
      );
      return nodes.find((node) => (node.textContent ?? "").includes("Gap"))?.dataset.clipId ?? "";
    });
    expect(gapId.length).toBeGreaterThan(0);
    await selectMirrorClip(page, gapId);
    await page.getByTestId("timeline-delete").click();
    await page.waitForFunction(
      () =>
        !Array.from(
          document.querySelectorAll(
            '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
          ),
        ).some((node) => (node.textContent ?? "").includes("Gap")),
      undefined,
      { timeout: 10_000 },
    );
    await waitClipCount(page, 7);
    // Undo the gap deletion (gap returns), then undo the lift (clip-broll returns).
    await page.getByTestId("timeline-undo").click();
    await page.waitForFunction(
      () =>
        Array.from(
          document.querySelectorAll(
            '[data-testid="timeline-mirror"] [data-track-kind="main"] [data-clip-id]',
          ),
        ).some((node) => (node.textContent ?? "").includes("Gap")),
      undefined,
      { timeout: 10_000 },
    );
    await waitClipCount(page, 8);
    await page.getByTestId("timeline-undo").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-mirror"] [data-clip-id="clip-broll"]') !==
        null,
      undefined,
      { timeout: 10_000 },
    );
    await waitClipCount(page, 8);

    // Bookmark + track add/mute/lock/hide controls.
    await page.getByTestId("timeline-add-bookmark").click();
    await page.getByTestId("timeline-bookmarks").waitFor({ timeout: 5_000 });
    await page.getByTestId("timeline-add-bookmark").click();
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-testid="timeline-bookmarks"] [data-bookmark-id]')
          .length === 2,
    );
    const bookmarkColors = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="timeline-bookmarks"] [data-bookmark-id]',
        ),
      ).map((node) => node.dataset.color ?? ""),
    );
    expect(new Set(bookmarkColors).size).toBe(2);
    await page
      .locator('[data-testid="timeline-bookmarks"] .studio-tl-bookmark__delete')
      .first()
      .click();
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-testid="timeline-bookmarks"] [data-bookmark-id]')
          .length === 1,
    );
    await page
      .locator('[data-testid="timeline-mirror"] [aria-label="Timeline bookmarks"]')
      .waitFor({ timeout: 5_000 });
    await page.getByTestId("track-mute-trk-audio").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="track-header-trk-audio"]')
          ?.getAttribute("data-muted") === "true",
    );
    await page.getByTestId("track-lock-trk-audio").click();
    await page.getByTestId("track-hide-trk-audio").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="track-header-trk-audio"]')
          ?.getAttribute("data-hidden") === "true",
    );
    expect(await page.getByTestId("track-hide-trk-audio").getAttribute("aria-pressed")).toBe(
      "true",
    );
    await openTimelineMenu(page);
    await page.getByTestId("timeline-add-overlay").click();
    await page.getByTestId("track-header-trk-overlay-1").waitFor();
    await page.getByTestId("track-remove-trk-overlay-1").click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="track-header-trk-overlay-1"]') === null,
    );

    // Quick stacked audio track action + zoom (More menu) + snap toggle.
    await page.getByTestId("timeline-add-audio-quick").click();
    await page.getByTestId("track-header-trk-audio-1").waitFor();
    await openTimelineMenu(page);
    await page.getByTestId("timeline-zoom-48").click();
    expect(await canvas.getAttribute("data-zoom")).toBe("48");
    await page.getByTestId("timeline-snap-toggle").click();
    expect(await page.getByTestId("timeline-snap-toggle").getAttribute("aria-pressed")).toBe(
      "false",
    );
    await page.getByTestId("timeline-snap-toggle").click();
    expect(await page.getByTestId("timeline-snap-toggle").getAttribute("aria-pressed")).toBe(
      "true",
    );

    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(
      await page.evaluate(
        () => document.querySelectorAll('[data-testid="timeline-panel"] [style]').length,
      ),
    ).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  }, 120_000);

  it("drags the timeline pointer with the mouse and keeps snapping disabled when toggled off", async () => {
    const { page, errors, canvas } = await openTimelineStudio(browser, server.origin);
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    // Scrub the playhead by mouse-dragging across the ruler.
    await page.mouse.move(box.x + 96, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 192, box.y + 12, { steps: 4 });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline-timecode"]')?.textContent === "00:00:02:00",
      undefined,
      { timeout: 5_000 },
    );
    await page.mouse.up();
    expect(await canvas.getAttribute("data-scrubbing")).toBeNull();
    // Disable snapping and drag the overlay clip near origin: it must not snap to 0.
    await page.getByTestId("timeline-snap-toggle").click();
    expect(await page.getByTestId("timeline-snap-toggle").getAttribute("aria-pressed")).toBe(
      "false",
    );
    const yOverlay = box.y + 24 + 22;
    await page.mouse.move(box.x + 126, yOverlay);
    await page.mouse.down();
    await page.mouse.move(box.x + 34, yOverlay, { steps: 4 });
    await page.mouse.up();
    await waitClipText(page, "clip-ovl", "00:00:00:01");
    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 90_000);

  it("reorders Main track clips by dragging", async () => {
    const { page, errors, canvas } = await openTimelineStudio(browser, server.origin);
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const yMain = box.y + 24 + 44 + 30;
    await page.mouse.move(box.x + 6 * 96 + 60, yMain);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, yMain, { steps: 5 });
    await page.mouse.up();
    await waitClipText(page, "clip-broll", "00:00:00:00");
    await waitClipText(page, "clip-intro", "00:00:05:00");
    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 90_000);
});
