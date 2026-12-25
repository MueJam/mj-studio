import type { Browser, BrowserContext } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "../design-system/design-system-browser-helpers";
import {
  launchBrowser,
  type RunningServer,
  startNextProduction,
  trackPage,
} from "../routes/next-foundation-helpers";
import { type ProjectsEdgeStub, STUB_IDS, startProjectsEdgeStub } from "./projects-edge-stub";

let stub: ProjectsEdgeStub;
let server: RunningServer;
let browser: Browser;

async function signedInContext(): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "muejam_test_session", value: "valid", url: server.origin }]);
  // Forward browser /api/** requests to the local EDGE_API stub because `next start` does not
  // mount the Cloudflare Worker proxy (`EDGE_API_ORIGIN` rewrites are dev-only in next.config.ts).
  await ctx.route("**/api/**", async (route) => {
    const req = route.request();
    const incoming = new URL(req.url());
    const target = `${stub.origin}${incoming.pathname}${incoming.search}`;
    const init: RequestInit = {
      method: req.method(),
      headers: {
        cookie: "muejam_test_session=valid",
        ...(req.headers()["content-type"] ? { "content-type": req.headers()["content-type"] } : {}),
        ...(req.headers().accept ? { accept: req.headers().accept } : {}),
      },
    };
    if (req.method() !== "GET" && req.method() !== "HEAD") init.body = req.postData() ?? "";
    const upstream = await fetch(target, init);
    const body = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get("content-type") ?? "application/json";
    await route.fulfill({
      status: upstream.status,
      headers: { "content-type": contentType },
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

describe("T-065 projects, templates, detail, and Creation Chat E2E", () => {
  beforeAll(async () => {
    stub = await startProjectsEdgeStub();
    server = await startNextProduction({ EDGE_API_ORIGIN: stub.origin });
    browser = await launchBrowser();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await stub?.close();
  });

  it("handles legacy query redirects, SSR 404 boundaries, and unauthenticated redirect", async () => {
    const unauth = await fetch(`${server.origin}/en/projects`, { redirect: "manual" });
    expect([302, 303, 307, 308]).toContain(unauth.status);
    expect(unauth.headers.get("location")).toContain("/en/sign-in?next=");

    const cookie = "muejam_test_session=valid";
    const redirNew = await fetch(`${server.origin}/en/projects?new=true`, {
      headers: { cookie },
      redirect: "manual",
    });
    expect([302, 303, 307, 308]).toContain(redirNew.status);
    expect(redirNew.headers.get("location")).toContain("/en/projects/new");

    const redirTpl = await fetch(`${server.origin}/ar/projects?tab=templates`, {
      headers: { cookie },
      redirect: "manual",
    });
    expect([302, 303, 307, 308]).toContain(redirTpl.status);
    expect(redirTpl.headers.get("location")).toContain("/ar/templates");

    const badNewCreate = await fetch(`${server.origin}/en/projects/new/create`, {
      headers: { cookie },
    });
    expect(badNewCreate.status).toBe(404);
  }, 30_000);

  it("runs create -> detail -> Creation Chat SSE -> approve -> Studio hard-nav flow", async () => {
    stub.state.creationMode = "ok";
    stub.state.projects = [];
    stub.state.jobs = [];
    const ctx = await signedInContext();
    const page = await ctx.newPage();
    const tracker = trackPage(page);

    await page.goto(`${server.origin}/en/projects/new`, { waitUntil: "load" });
    await page.getByLabel(/project title/i).fill("Launch Cut");
    await page.getByRole("button", { name: /create project/i }).click();
    await page.waitForURL(`**/en/projects/${STUB_IDS.projectId}`);
    await page.getByRole("heading", { name: "Launch Cut" }).waitFor();
    expect(await page.locator('[data-hard-nav="studio"]').count()).toBeGreaterThan(0);

    await page.getByRole("link", { name: /creation chat/i }).click();
    await page.waitForURL(`**/en/projects/${STUB_IDS.projectId}/create`);
    await page.getByLabel(/describe your edit/i).fill("Make a 30s launch reel");
    await page.getByRole("button", { name: /run creation chat/i }).click();
    await page.getByText(/drafting storyboard/i).waitFor();
    await page.getByRole("button", { name: /approve & open studio/i }).click();

    await assertCleanWidths(page, "creation-chat-en");
    const serious = (await axeViolations(page)).filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(serious).toEqual([]);

    const studioLink = page.locator('[data-hard-nav="studio"]').first();
    await studioLink.click();
    await page.waitForURL(`**/en/studio/${STUB_IDS.projectId}`);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
    expect(tracker.errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it("reuses templates with single POST /use call and shows honest unavailable notice on 404", async () => {
    stub.state.templatesMode = "ok";
    stub.state.useTemplateCalls = 0;
    const ctx = await signedInContext();
    const page = await ctx.newPage();

    await page.goto(`${server.origin}/en/templates`, { waitUntil: "load" });
    await page.getByRole("link", { name: /use template/i }).click();
    await page.waitForURL(`**/en/projects/new?template=${STUB_IDS.templateId}`);
    await page.getByText(/cairo shorts/i).waitFor();
    expect(stub.state.useTemplateCalls).toBe(1);

    stub.state.templatesMode = "unmounted";
    await page.goto(`${server.origin}/ar/templates`, { waitUntil: "load" });
    await page.getByTestId("templates-unavailable").waitFor();
    expect(await page.locator("html").getAttribute("dir")).toBe("rtl");
    await assertCleanWidths(page, "templates-ar");
    await ctx.close();
  }, 60_000);

  it("surfaces 402 insufficient credits with /pricing link and blocks missing project composer", async () => {
    stub.state.creationMode = "insufficient_credits";
    stub.state.projects = [
      { id: STUB_IDS.projectId, title: "Launch Cut", description: "", timelineRev: 1 },
    ];
    const ctx = await signedInContext();
    const page = await ctx.newPage();

    await page.goto(`${server.origin}/en/projects/${STUB_IDS.projectId}/create`, {
      waitUntil: "load",
    });
    await page.getByLabel(/describe your edit/i).fill("Need more credits");
    await page.getByRole("button", { name: /run creation chat/i }).click();
    await page.getByText(/insufficient credits/i).waitFor();
    expect(await page.locator('a[href="/en/pricing"]').count()).toBeGreaterThan(0);

    await page.goto(`${server.origin}/en/projects/550e8400-e29b-41d4-a716-446655440999/create`, {
      waitUntil: "load",
    });
    await page.getByTestId("creation-project-not-found").waitFor();
    expect(await page.locator("h1").count()).toBe(1);
    expect(await page.getByLabel(/describe your edit/i).count()).toBe(0);
    await ctx.close();
  }, 60_000);
});
