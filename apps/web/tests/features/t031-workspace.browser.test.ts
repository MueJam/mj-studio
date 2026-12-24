import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";
import { openTimelineStudio, watchErrors } from "./timeline-browser-helpers";

let server: TestPreviewServer;
let browser: Browser;

function filterPreviewApi404(errors: readonly string[]): string[] {
  // Static vite preview has no Edge API server mounted, so /api/* offline probes return 404.
  return errors.filter(
    (entry) => !(entry.includes("404 (Not Found)") && entry.startsWith("console:")),
  );
}

describe("T-031 Transcript rough-cut, Recipes (/r/:slug) & Brand Kits in Chromium", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("cuts silences with 1-click O(1) undo/redo, applies recipes (including aspect ratio), and renders /r/:slug and /brand-kits CSP-safely", async () => {
    const { page, errors } = await openTimelineStudio(browser, server.origin);
    const workspace = page.getByTestId("studio-workspace");
    const beforeClips = Number(await workspace.getAttribute("data-clip-count"));

    // 1. Transcript tab: load sample & remove silences -> clip count increases -> Ctrl+Z restores exactly!
    await page.getByTestId("bin-tab-transcript").click();
    await page.getByTestId("transcript-load-sample").click();
    await page.getByTestId("transcript-remove-silences").click();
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
    const afterCutClips = Number(await workspace.getAttribute("data-clip-count"));
    expect(afterCutClips).toBeGreaterThan(beforeClips);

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
      afterCutClips,
      { timeout: 10_000 },
    );

    // 2. Recipes tab: 1-click apply switches studio aspect ratio and shows confirmation notice
    await page.getByTestId("bin-tab-recipes").click();
    await page.getByTestId("recipe-apply-short-form-punchy").click();
    await page.getByTestId("recipes-notice").waitFor({ state: "visible" });
    expect(await page.getByTestId("recipes-notice").textContent()).toContain("Short-Form Punchy");
    expect(await page.getByTestId("viewport-frame").getAttribute("data-aspect")).toBe("9:16");
    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(filterPreviewApi404(errors)).toEqual([]);
    await page.close();

    // 3. Public recipe share page (/r/podcast-clean)
    const appPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const appErrors = watchErrors(appPage);
    await appPage.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        window.__cspViolations?.push({
          violatedDirective: event.violatedDirective,
          blockedURI: event.blockedURI,
        });
      });
    });
    await appPage.goto(`${server.origin}/r/podcast-clean`, { waitUntil: "load" });
    await appPage.getByTestId("public-recipe-page").waitFor({ state: "visible" });
    expect(await appPage.getByTestId("public-recipe-page").textContent()).toContain(
      "Podcast Clean",
    );
    expect(await appPage.evaluate(() => window.__cspViolations ?? [])).toEqual([]);

    // 4. Brand Kits page (/brand-kits) with CSP-safe canvas swatches
    await appPage.route("**/api/auth/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Creator",
            email: "creator@example.com",
            emailVerified: true,
            createdAt: "2026-12-24T00:00:00.000Z",
            updatedAt: "2026-12-24T00:00:00.000Z",
          },
          session: {
            id: "22222222-2222-4222-8222-222222222222",
            token: "test-session",
            userId: "11111111-1111-4111-8111-111111111111",
            expiresAt: "2027-01-24T00:00:00.000Z",
            createdAt: "2026-12-24T00:00:00.000Z",
            updatedAt: "2026-12-24T00:00:00.000Z",
          },
        }),
      }),
    );
    await appPage.goto(`${server.origin}/brand-kits`, { waitUntil: "load" });
    await appPage.getByTestId("brand-kit-manager").waitFor({ state: "visible" });
    expect(await appPage.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(filterPreviewApi404(appErrors)).toEqual([]);
    await appPage.close();
  }, 60_000);
});
