import type { Browser, BrowserContext } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "../design-system/design-system-browser-helpers";
import {
  installViolationCollector,
  launchBrowser,
  type RunningServer,
  readViolations,
  startNextProduction,
  trackPage,
} from "../routes/next-foundation-helpers";
import { startToolsEdgeStub, TOOLS_STUB_IDS, type ToolsEdgeStub } from "./tools-edge-stub";

let stub: ToolsEdgeStub;
let server: RunningServer;
let browser: Browser;

async function signedInContext(): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "muejam_test_session", value: "valid", url: server.origin }]);
  await ctx.route("**/api/**", async (route) => {
    const req = route.request();
    const incoming = new URL(req.url());
    const init: RequestInit = {
      method: req.method(),
      headers: {
        cookie: "muejam_test_session=valid",
        ...(req.headers()["content-type"] ? { "content-type": req.headers()["content-type"] } : {}),
      },
    };
    if (req.method() !== "GET" && req.method() !== "HEAD") init.body = req.postData() ?? "";
    const upstream = await fetch(`${stub.origin}${incoming.pathname}${incoming.search}`, init);
    const body = Buffer.from(await upstream.arrayBuffer());
    await route.fulfill({
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
      body,
    });
  });
  return ctx;
}

async function assertCleanWidths(
  page: Awaited<ReturnType<BrowserContext["newPage"]>>,
  label: string,
): Promise<void> {
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflow, `${label} overflow @ ${width}px`).toBe(false);
  }
}

describe("T-066 AI Tools Hub & 11 workspaces Playwright E2E", () => {
  beforeAll(async () => {
    stub = await startToolsEdgeStub();
    server = await startNextProduction({ EDGE_API_ORIGIN: stub.origin });
    browser = await launchBrowser();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await stub?.close();
  });

  it("enforces auth redirect, SSR 404 on unknown tool, hub EN/AR RTL, axe, and zero video-studio API calls", async () => {
    const unauth = await fetch(`${server.origin}/en/tools`, { redirect: "manual" });
    expect([302, 303, 307, 308]).toContain(unauth.status);
    expect(unauth.headers.get("location")).toContain("/en/sign-in?next=");

    const unknown = await fetch(`${server.origin}/en/tools/not-a-tool`, {
      headers: { cookie: "muejam_test_session=valid" },
    });
    expect(unknown.status).toBe(404);

    const ctx = await signedInContext();
    const page = await ctx.newPage();
    await installViolationCollector(page);
    await page.goto(`${server.origin}/en/tools`, { waitUntil: "load" });
    expect(await page.locator("h1").count()).toBe(1);
    expect(await page.getByTestId("tools-hub").count()).toBe(1);
    await assertCleanWidths(page, "tools-hub-en");
    const axe = (await axeViolations(page)).filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(axe).toEqual([]);

    await page.goto(`${server.origin}/ar/tools`, { waitUntil: "load" });
    expect(await page.locator("html").getAttribute("dir")).toBe("rtl");
    expect(await page.locator("h1").count()).toBe(1);
    await assertCleanWidths(page, "tools-hub-ar");

    stub.state.toolsCalls = [];
    await page.goto(`${server.origin}/en/tools/video-studio`, { waitUntil: "load" });
    expect(await page.locator("h1").count()).toBe(1);
    await page.locator('[data-hard-nav="studio"]').waitFor();
    expect(stub.state.toolsCalls).toEqual([]);
    expect(await readViolations(page)).toEqual([]);
    await ctx.close();
  }, 60_000);

  it("runs media tool estimate -> generate -> attach project -> Studio hard-nav, and keeps stock-sfx CSP clean", async () => {
    stub.state.mode = "ok";
    stub.state.jobs = [];
    const ctx = await signedInContext();
    const page = await ctx.newPage();
    await installViolationCollector(page);
    const tracker = trackPage(page);

    await page.goto(`${server.origin}/en/tools/tts-voiceover`, { waitUntil: "load" });
    expect(await page.locator("h1").count()).toBe(1);
    await page.getByRole("button", { name: /estimate credits/i }).click();
    await page.getByText("12 cr").waitFor();
    await page.getByLabel(/creative brief/i).fill("Launch voiceover");
    await page.getByRole("button", { name: /run tool/i }).click();
    await page.getByText(/hook -> demo -> cta/i).waitFor();

    await page.getByLabel(/^project$/i).selectOption(TOOLS_STUB_IDS.projectId);
    await page.getByRole("button", { name: /add to project/i }).click();
    await page.getByRole("link", { name: /open project in studio/i }).click();
    await page.waitForURL(`**/en/studio/${TOOLS_STUB_IDS.projectId}`);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);

    await page.goto(`${server.origin}/en/tools/stock-sfx`, { waitUntil: "load" });
    expect(await page.locator("h1").count()).toBe(1);
    await page.getByLabel(/stock search query/i).fill("whoosh");
    await page.getByRole("button", { name: /search stock/i }).click();
    await page.getByRole("link", { name: /open source link/i }).waitFor();
    expect(await readViolations(page)).toEqual([]);
    expect(tracker.errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it("covers text tool failure/retry, in-flight cancel, 402 -> /pricing, and 404 unavailable", async () => {
    stub.state.mode = "fail_once";
    stub.state.failedOnce = false;
    stub.state.jobs = [];
    const ctx = await signedInContext();
    const page = await ctx.newPage();

    await page.goto(`${server.origin}/en/tools/script-writer`, { waitUntil: "load" });
    await page.getByLabel(/creative brief/i).fill("Write a hook");
    await page.getByRole("button", { name: /run tool/i }).click();
    await page.getByText(/credit hold was released/i).waitFor();
    await page.getByRole("button", { name: /run tool/i }).click();
    await page.getByText(/hook -> demo -> cta/i).waitFor();

    stub.state.mode = "slow";
    await page.getByRole("button", { name: /run tool/i }).click();
    await page.getByRole("button", { name: /cancel/i }).click();
    await page.getByText(/cancelled locally/i).waitFor();

    stub.state.mode = "insufficient_credits";
    await page.getByRole("button", { name: /run tool/i }).click();
    await page.getByText(/insufficient credits/i).waitFor();
    expect(await page.locator('a[href="/en/pricing"]').count()).toBeGreaterThan(0);

    stub.state.mode = "unmounted";
    await page.goto(`${server.origin}/en/tools/ai-image`, { waitUntil: "load" });
    expect(await page.locator("h1").count()).toBe(1);
    await page.getByTestId("tools-unavailable").waitFor();
    await ctx.close();
  }, 60_000);
});
