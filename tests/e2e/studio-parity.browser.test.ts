import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "../../apps/web/node_modules/playwright-core";
import {
  startTestPreviewServer,
  type TestPreviewServer,
} from "../../apps/web/tests/routes/preview-server";
import { attachTelemetry, launchE2eBrowser, readCspViolations } from "./helpers";

interface HandleTracker {
  openVideoFrames: number;
  openAudioData: number;
}

type FrameCtor = new (...args: ConstructorParameters<typeof VideoFrame>) => VideoFrame;
type AudioCtor = new (...args: ConstructorParameters<typeof AudioData>) => AudioData;

declare global {
  interface Window {
    __handleTracker?: HandleTracker;
    VideoFrame: FrameCtor;
    AudioData: AudioCtor;
  }
}

let server: TestPreviewServer;
let browser: Browser;

async function mockStudioApis(page: Page): Promise<void> {
  await page.route("**/api/usage**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        availableCredits: 420,
        reservedCredits: 10,
        planTier: "pro",
        entries: [],
      }),
    }),
  );
  await page.route("**/api/auth/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: null, session: null }),
    }),
  );
  await page.route("**/api/voice/egyptian-catalog**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        voices: [{ id: "eg-cairo-1", name: "Cairo Narrator", dialect: "Egyptian Arabic" }],
      }),
    }),
  );
  await page.route("**/api/templates**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        templates: [{ id: "tpl-1", name: "Daily Short", category: "shorts" }],
      }),
    }),
  );
  await page.route("**/api/youtube/channels**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ channels: [{ channelId: "ch-1", title: "Muejam Channel" }] }),
    }),
  );
  await page.route("**/api/user/shared-wallet**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ availableCredits: 420, reservedCredits: 10, planTier: "pro" }),
    }),
  );
  await page.route("**/api/user/payments**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ payments: [] }),
    }),
  );
  await page.route("**/api/effects**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ effects: [] }),
    }),
  );
}

describe("T-054 Studio Parity E2E: COOP/COEP, Lazy Panels & Modals, 0 Leaks, 0 Re-renders/s", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await launchE2eBrowser();
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("loads /studio isolated with CSP clean, lazy panels/modals accessible, 0 handle leaks, 0 re-renders/s", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const { errors } = await attachTelemetry(page);
    const notFoundUrls: string[] = [];
    page.on("response", (res) => {
      if (res.status() === 404) notFoundUrls.push(res.url());
    });
    await mockStudioApis(page);
    await page.addInitScript(() => {
      const tracker: HandleTracker = { openVideoFrames: 0, openAudioData: 0 };
      window.__handleTracker = tracker;
      const OrigVF = globalThis.VideoFrame;
      if (typeof OrigVF === "function") {
        const WrappedVF = function (...args: ConstructorParameters<typeof VideoFrame>): VideoFrame {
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
        Object.defineProperty(window, "VideoFrame", { value: WrappedVF, configurable: true });
      }
      const OrigAD = globalThis.AudioData;
      if (typeof OrigAD === "function") {
        const WrappedAD = function (...args: ConstructorParameters<typeof AudioData>): AudioData {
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
        Object.defineProperty(window, "AudioData", { value: WrappedAD, configurable: true });
      }
    });

    const response = await page.goto(`${server.origin}/studio/workspace`, { waitUntil: "load" });
    expect(response?.status()).toBe(200);
    expect(response?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(response?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);

    await page.getByTestId("studio-extra-panel-strip").waitFor({ state: "visible" });
    await page.getByTestId("studio-modal-actions").waitFor({ state: "visible" });

    // Lazy panels open on demand and display content.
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
      await page.getByTestId(`panel-${id}`).waitFor({ state: "visible" });
    }
    await page.getByTestId("open-panel-thumbnail").click();
    await page.getByTestId("panel-thumbnail").waitFor({ state: "hidden" });

    // Accessible lazy modals open with role="dialog", aria-modal="true", close on Escape, and restore focus.
    const modalPairs = [
      ["open-template-modal", "template-save-modal"],
      ["open-youtube-modal", "youtube-publish-modal"],
      ["open-credits-modal", "credits-modal"],
    ] as const;
    for (const [triggerId, modalId] of modalPairs) {
      const trigger = page.getByTestId(triggerId);
      await trigger.click();
      const dialog = page.getByTestId(modalId);
      await dialog.waitFor({ state: "visible" });
      expect(await dialog.getAttribute("role")).toBe("dialog");
      expect(await dialog.getAttribute("aria-modal")).toBe("true");
      await page.keyboard.press("Tab");
      const insideAfterTab = await page.evaluate(
        (id) =>
          document.querySelector(`[data-testid="${id}"]`)?.contains(document.activeElement) ??
          false,
        modalId,
      );
      expect(insideAfterTab).toBe(true);
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      const insideAfterShiftTab = await page.evaluate(
        (id) =>
          document.querySelector(`[data-testid="${id}"]`)?.contains(document.activeElement) ??
          false,
        modalId,
      );
      expect(insideAfterShiftTab).toBe(true);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      const restored = await page.evaluate(
        (id) => document.activeElement?.getAttribute("data-testid") === id,
        triggerId,
      );
      expect(restored).toBe(true);
    }

    // Non-vacuous proof: render counter increments on real StudioShellView state update.
    const workspace = page.getByTestId("studio-workspace");
    const rendersInitial = Number(await workspace.getAttribute("data-render-count"));
    expect(rendersInitial).toBeGreaterThanOrEqual(1);
    await page.getByTestId("open-diff-drawer").click();
    await page.getByTestId("diff-drawer").waitFor({ state: "visible" });
    const rendersAfterOpen = Number(await workspace.getAttribute("data-render-count"));
    expect(rendersAfterOpen).toBeGreaterThan(rendersInitial);
    await page.keyboard.press("Escape");
    await page.getByTestId("diff-drawer").waitFor({ state: "hidden" });

    // 0 React re-renders/s during playback tick check.
    await page.getByTestId("transport-play").click();
    await page.waitForTimeout(250);
    const rendersBefore = Number(await workspace.getAttribute("data-render-count"));
    await page.waitForTimeout(1_100);
    const rendersAfter = Number(await workspace.getAttribute("data-render-count"));
    expect(rendersAfter).toBe(rendersBefore);
    await page.getByTestId("transport-play").click();

    // 0 leaked VideoFrame / AudioData handles.
    const handles = await page.evaluate(
      () => window.__handleTracker ?? { openVideoFrames: 0, openAudioData: 0 },
    );
    expect(handles.openVideoFrames).toBe(0);
    expect(handles.openAudioData).toBe(0);

    expect(await readCspViolations(page)).toEqual([]);
    const hasLocalWasm = existsSync(resolve(process.cwd(), "apps/web/dist/wasm/muejam_kernel.js"));
    const unexpected404s = hasLocalWasm
      ? notFoundUrls
      : notFoundUrls.filter((url) => !url.endsWith("/wasm/muejam_kernel.js"));
    expect(unexpected404s).toEqual([]);
    const allowedErrors = hasLocalWasm ? 0 : notFoundUrls.length - unexpected404s.length;
    const realErrors = errors.filter(
      (msg, idx) =>
        !(
          allowedErrors > 0 &&
          idx < allowedErrors &&
          msg ===
            "console: Failed to load resource: the server responded with a status of 404 (Not Found)"
        ),
    );
    expect(realErrors).toEqual([]);
    await page.close();
  }, 60_000);
});
