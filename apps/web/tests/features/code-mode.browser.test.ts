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
    const aiPlan = {
      title: "Lower third overlay",
      summary: "Animated lower third for Sara Ali",
      planMarkdown:
        "# AI Plan — Lower third overlay\n\n## What I will build\n- Animated lower-third plate\n- Name and role text\n\n## Specs\n| Property | Value |\n| --- | --- |\n| Resolution | 720 × 1280 px |\n| Duration | 90 frames |\n\n**Approve & build** to create this component.",
      script:
        'const component = defineComponent({id:"ai-lower-third-test",name:"AI Lower Third",widthPx:720,heightPx:1280,durationInFrames:90,root:AbsoluteFill({children:[Rect({id:"plate",props:{x:40,y:1080,width:520,height:120,fill:"#111113",cornerRadius:20}}),Text({id:"name",props:{x:80,y:1134,text:"Sara Ali",fontSizePx:42,fill:"#f6f0e6"}})]})});createDeltaBundle({bundleId:transactionId("bundle-ai-test"),baseRev:revisionNumber(getSummary().revision),mode:mode === "propose" ? ExecuteMode.Propose : ExecuteMode.DryRun,transactions:[],components:[component]});',
    };
    await page.route("**/api/ai/code-mode/plan", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(aiPlan),
      }),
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
