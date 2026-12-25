import type { Browser, BrowserContext, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BillingEdgeStub, startBillingEdgeStub } from "../billing/billing-edge-stub";
import { axeViolations } from "../design-system/design-system-browser-helpers";
import {
  installViolationCollector,
  launchBrowser,
  type RunningServer,
  readViolations,
  startNextProduction,
} from "../routes/next-foundation-helpers";

let stub: BillingEdgeStub;
let server: RunningServer;
let browser: Browser;

async function setupContext(width = 1440, height = 900): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width, height } });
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
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      const buf = req.postDataBuffer();
      if (buf !== null) init.body = new Uint8Array(buf);
    }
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

async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
}

describe("T-068 MFA admin payments browser proof (offline EDGE_API_ORIGIN stub)", () => {
  beforeAll(async () => {
    stub = await startBillingEdgeStub();
    server = await startNextProduction({ EDGE_API_ORIGIN: stub.origin });
    browser = await launchBrowser();
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await stub?.close();
  });

  it("redirects anon, blocks non-admin & non-MFA reviewer fail-closed with zero queue leak", async () => {
    stub.setMode("anon");
    const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const p = await anonCtx.newPage();
      await p.goto(`${server.origin}/en/admin/payments`);
      await p.waitForURL(/\/en\/sign-in\?next=/);
    } finally {
      await anonCtx.close();
    }

    stub.setMode("free");
    const userCtx = await setupContext();
    try {
      const p = await userCtx.newPage();
      await p.goto(`${server.origin}/en/admin/payments`, { waitUntil: "networkidle" });
      await p.getByTestId("permission-state").waitFor({ state: "visible" });
      expect(await p.getByTestId("admin-payments-workspace").count()).toBe(0);
      const userApiStatus = await p.evaluate(
        async () => (await fetch("/api/admin/payments")).status,
      );
      expect(userApiStatus).toBe(403);
    } finally {
      await userCtx.close();
    }

    stub.setMode("reviewer_no_mfa");
    const noMfaCtx = await setupContext();
    try {
      const p = await noMfaCtx.newPage();
      await p.goto(`${server.origin}/en/admin/payments`, { waitUntil: "networkidle" });
      await p.getByTestId("admin-mfa-security-link").waitFor({ state: "visible" });
      expect(await p.getByTestId("admin-payments-workspace").count()).toBe(0);
      const noMfaStatus = await p.evaluate(async () => (await fetch("/api/admin/payments")).status);
      expect(noMfaStatus).toBe(403);
    } finally {
      await noMfaCtx.close();
    }
  }, 60_000);

  it("allows MFA reviewer to filter, handle 409 conflict, approve, and passes EN/AR axe AA", async () => {
    stub.setMode("reviewer_mfa");
    const ctx = await setupContext(1440, 900);
    const page = await ctx.newPage();
    await installViolationCollector(page);
    try {
      await page.goto(`${server.origin}/en/admin`, { waitUntil: "networkidle" });
      await page.waitForURL(/\/en\/admin\/payments$/);
      await page.getByTestId("admin-session-row-sess-1").waitFor({ state: "visible" });
      expect(await readViolations(page)).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);
      await expectNoOverflow(page);

      stub.setForceConflictNextReview(true);
      await page.getByTestId("admin-approve-sess-1").click();
      await page.getByTestId("admin-review-confirm").click();
      await page.getByTestId("admin-queue-error").waitFor({ state: "visible" });

      await page.getByTestId("admin-approve-sess-1").click();
      await page.getByTestId("admin-review-note").fill("Matched bank ledger");
      await page.getByTestId("admin-review-confirm").click();
      await page.getByTestId("admin-queue-empty").waitFor({ state: "visible" });

      await page.getByTestId("admin-filter-approved").click();
      await page.getByTestId("admin-session-row-sess-1").waitFor({ state: "visible" });
    } finally {
      await ctx.close();
    }

    const arCtx = await setupContext(360, 800);
    const arPage = await arCtx.newPage();
    try {
      await arPage.goto(`${server.origin}/ar/admin/payments`, { waitUntil: "networkidle" });
      await arPage.getByTestId("admin-payments-workspace").waitFor({ state: "visible" });
      await expectNoOverflow(arPage);
      expect(await axeViolations(arPage)).toEqual([]);
    } finally {
      await arCtx.close();
    }
  }, 60_000);
});
