import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";
import { openTimelineStudio } from "./timeline-browser-helpers";

let server: TestPreviewServer;
let browser: Browser;

beforeAll(async () => {
  server = await startTestPreviewServer();
  browser = await chromium.launch({ channel: "chrome", headless: true });
}, 90_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe("AI Code Mode chat flow in Studio", () => {
  it("prompts, returns a Markdown plan, builds only after approval, and shows previews CSP-safely", async () => {
    const { page, errors } = await openTimelineStudio(browser, server.origin);
    await page.route("**/api/ai/code-mode/plan", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
    );
    await page.getByTestId("bin-tab-code").click();
    await page.getByTestId("code-mode-panel").waitFor({ state: "visible" });
    const prompt = page.locator("#code-mode-prompt");
    await prompt.fill('Build a lower third for "Sara Ali" in 9:16 for 3 seconds');
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByTestId("code-ai-plan").waitFor({ state: "visible", timeout: 30_000 });
    const planText = await page.getByTestId("code-ai-plan").textContent();
    expect(planText).toContain("What I will build");
    expect(planText).toContain("Approve & build");
    expect(await page.getByTestId("code-download-plan").isVisible()).toBe(true);

    const beforeBuild = await page.getByTestId("code-mode-panel").textContent();
    expect(beforeBuild).toContain("0 saved");

    await page.getByTestId("code-approve-build").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="code-mode-panel"]')?.textContent?.includes("1 saved"),
      undefined,
      { timeout: 15_000 },
    );
    const afterBuild = await page.getByTestId("code-mode-panel").textContent();
    expect(afterBuild).toContain("Built and saved 1 component");
    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
