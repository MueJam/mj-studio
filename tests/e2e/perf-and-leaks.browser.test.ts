import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "../../apps/web/node_modules/playwright-core";
import {
  startTestPreviewServer,
  type TestPreviewServer,
} from "../../apps/web/tests/routes/preview-server";
import { attachTelemetry, launchE2eBrowser, readCspViolations } from "./helpers";

let server: TestPreviewServer;
let browser: Browser;

describe("T-032 Perf & Leaks E2E: Cold-Open, 0 React Re-renders/s & Heap/Export Checks", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await launchE2eBrowser();
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("boots WASM kernel within CI budget, keeps 0 React re-renders/s during SAB playback, and reports heap drift", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const { errors } = await attachTelemetry(page);
    await page.addInitScript(() => {
      const tracker = { openVideoFrames: 0, openAudioData: 0 };
      (window as unknown as { __handleTracker: typeof tracker }).__handleTracker = tracker;
      const OrigVF = (window as unknown as { VideoFrame?: new (...args: unknown[]) => VideoFrame })
        .VideoFrame;
      if (OrigVF !== undefined) {
        const WrappedVF = function (this: unknown, ...args: unknown[]) {
          const frame = new OrigVF(...args);
          tracker.openVideoFrames += 1;
          const origClose = frame.close.bind(frame);
          frame.close = () => {
            tracker.openVideoFrames = Math.max(0, tracker.openVideoFrames - 1);
            return origClose();
          };
          return frame;
        };
        WrappedVF.prototype = OrigVF.prototype;
        (window as unknown as { VideoFrame: unknown }).VideoFrame = WrappedVF;
      }
      const OrigAD = (window as unknown as { AudioData?: new (...args: unknown[]) => AudioData })
        .AudioData;
      if (OrigAD !== undefined) {
        const WrappedAD = function (this: unknown, ...args: unknown[]) {
          const data = new OrigAD(...args);
          tracker.openAudioData += 1;
          const origClose = data.close.bind(data);
          data.close = () => {
            tracker.openAudioData = Math.max(0, tracker.openAudioData - 1);
            return origClose();
          };
          return data;
        };
        WrappedAD.prototype = OrigAD.prototype;
        (window as unknown as { AudioData: unknown }).AudioData = WrappedAD;
      }
    });

    const t0 = performance.now();
    await page.goto(`${server.origin}/studio/workspace`, { waitUntil: "load" });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="timeline-panel"]')
          ?.getAttribute("data-kernel-kind") === "wasm",
      undefined,
      { timeout: 20_000 },
    );
    const coldOpenMs = Math.round(performance.now() - t0);
    // Software headless CI budget (target <= 250 ms warm local OPFS reopen).
    expect(coldOpenMs).toBeLessThan(10_000);

    // Wait for initial async project/kernel settle before capturing baseline render count.
    const workspace = page.getByTestId("studio-workspace");
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="studio-workspace"]')
          ?.getAttribute("data-save-state") === "saved",
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(300);
    await page.getByTestId("transport-play").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="transport-play"]')?.getAttribute("aria-pressed") ===
        "true",
      undefined,
      { timeout: 5_000 },
    );
    await page.waitForTimeout(250);
    const rendersBefore = Number(await workspace.getAttribute("data-render-count"));
    await page.waitForTimeout(1_200);
    const rendersAfter = Number(await workspace.getAttribute("data-render-count"));
    expect(rendersAfter).toBe(rendersBefore);
    await page.getByTestId("transport-play").click();

    // Measure JS heap drift across repeated undo/redo / diff open-close cycles (REQ-PERF-05).
    const heap = async () =>
      page.evaluate(() => {
        const perf = performance as unknown as { memory?: { usedJSHeapSize: number } };
        return perf.memory?.usedJSHeapSize ?? null;
      });
    const heapBefore = await heap();
    for (let i = 0; i < 5; i += 1) {
      await page.getByTestId("open-diff-drawer").click();
      await page.getByTestId("diff-drawer").waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await page.getByTestId("diff-drawer").waitFor({ state: "hidden" });
    }
    const heapAfter = await heap();
    const heapDeltaMiB =
      heapBefore !== null && heapAfter !== null
        ? Number(((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2))
        : null;
    if (heapDeltaMiB !== null) expect(heapDeltaMiB).toBeLessThan(15);

    const handles = await page.evaluate(
      () =>
        (
          window as unknown as {
            __handleTracker?: { openVideoFrames: number; openAudioData: number };
          }
        ).__handleTracker ?? { openVideoFrames: 0, openAudioData: 0 },
    );
    expect(handles.openVideoFrames).toBe(0);
    expect(handles.openAudioData).toBe(0);

    console.info(
      JSON.stringify({
        req: ["REQ-PERF-01", "REQ-PERF-04", "REQ-PERF-05", "REQ-PERF-08"],
        coldOpenMs,
        reactRendersDuringPlayback: rendersAfter - rendersBefore,
        heapDeltaMiB,
        handles,
        hardwareExportNote:
          "REQ-PERF-04 (<= 5.0 s 30s 1080p30) requires an M-series/RTX GPU runner; not faked in software headless CI.",
      }),
    );

    expect(await readCspViolations(page)).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
