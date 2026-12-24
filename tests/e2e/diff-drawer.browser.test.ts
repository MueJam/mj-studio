import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "../../apps/web/node_modules/playwright-core";
import {
  startTestPreviewServer,
  type TestPreviewServer,
} from "../../apps/web/tests/routes/preview-server";
import { attachTelemetry, launchE2eBrowser, readCspViolations } from "./helpers";

let server: TestPreviewServer;
let browser: Browser;

describe("T-032 E2E: Visual Timeline Diff Drawer, Spend Firewall & O(1) Undo/Redo", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await launchE2eBrowser();
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("previews Code Mode DeltaBundle, enforces spend/policy/256 KiB caps, and commits with O(1) undo/redo", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const { errors } = await attachTelemetry(page);
    await page.goto(`${server.origin}/studio/workspace`, { waitUntil: "load" });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="timeline-panel"]')
          ?.getAttribute("data-kernel-kind") === "wasm",
      undefined,
      { timeout: 20_000 },
    );

    const workspace = page.getByTestId("studio-workspace");
    const beforeClips = Number(await workspace.getAttribute("data-clip-count"));

    // 1. Open lazy Diff drawer & inspect 500-intent prompt-injection block
    await page.getByTestId("open-diff-drawer").click();
    await page.getByTestId("diff-drawer").waitFor({ state: "visible" });
    await page.getByTestId("diff-mini-timeline").waitFor({ state: "visible" });
    await page.getByTestId("diff-sample-injection").click();
    expect(await page.getByTestId("diff-intent-count").textContent()).toBe("500");
    expect(await page.getByTestId("diff-spend-gate").getAttribute("data-blocked")).toBe("true");
    expect(await page.getByTestId("diff-commit-btn").isDisabled()).toBe(true);

    // 2. Paid AI (50 cr) stays disabled until spend checkbox is explicitly checked
    await page.getByTestId("diff-sample-paid").click();
    expect(await page.getByTestId("diff-credits-total").textContent()).toBe("50");
    expect(await page.getByTestId("diff-commit-btn").isDisabled()).toBe(true);
    await page.getByTestId("diff-spend-approve-checkbox").check();
    expect(await page.getByTestId("diff-commit-btn").isDisabled()).toBe(false);

    // 3. Reject > 256 KiB JSON pre-parse
    await page.locator(".studio-diff__json > summary").click();
    const oversized = `{"pad":"${"x".repeat(262_200)}"}`;
    await page.getByTestId("diff-json-textarea").fill(oversized);
    await page.getByTestId("diff-json-load").click();
    await page.getByTestId("diff-json-error").waitFor({ state: "visible" });

    // 4. Commit rough-cut bundle -> clip count rises -> Ctrl+Z restores exact count in O(1)
    await page.getByTestId("diff-sample-roughcut").click();
    expect(await page.getByTestId("diff-commit-btn").isDisabled()).toBe(false);
    await page.getByTestId("diff-commit-btn").click();
    await page.getByTestId("diff-drawer").waitFor({ state: "hidden" });
    await page.waitForFunction(
      (prev) =>
        Number(
          document
            .querySelector('[data-testid="studio-workspace"]')
            ?.getAttribute("data-clip-count"),
        ) > prev,
      beforeClips,
      { timeout: 10_000 },
    );
    const afterClips = Number(await workspace.getAttribute("data-clip-count"));

    await page.getByTestId("timeline-canvas").focus();
    await page.keyboard.press("Control+z");
    await page.waitForFunction(
      (expected) =>
        Number(
          document
            .querySelector('[data-testid="studio-workspace"]')
            ?.getAttribute("data-clip-count"),
        ) === expected,
      beforeClips,
      { timeout: 10_000 },
    );
    await page.keyboard.press("Control+Shift+z");
    await page.waitForFunction(
      (expected) =>
        Number(
          document
            .querySelector('[data-testid="studio-workspace"]')
            ?.getAttribute("data-clip-count"),
        ) === expected,
      afterClips,
      { timeout: 10_000 },
    );

    // 5. Escape closes drawer cleanly, 0 CSP violations, 0 errors
    await page.getByTestId("open-diff-drawer").click();
    await page.getByTestId("diff-drawer").waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await page.getByTestId("diff-drawer").waitFor({ state: "hidden" });

    expect(await readCspViolations(page)).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
