import type { Browser, BrowserContext, Page, Route } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "../design-system/design-system-browser-helpers";
import {
  installViolationCollector,
  launchBrowser,
  type RunningServer,
  readViolations,
  startNextProduction,
} from "../routes/next-foundation-helpers";
import { type BillingEdgeStub, startBillingEdgeStub, TINY_PNG_BYTES } from "./billing-edge-stub";

let stub: BillingEdgeStub;
let server: RunningServer;
let browser: Browser;

async function forwardApiRoute(route: Route): Promise<void> {
  const req = route.request();
  const incoming = new URL(req.url());
  if (incoming.pathname === "/api/payments/paymob" && req.method() === "POST") {
    expect(req.postData() ?? "").toContain("product_key=creator_monthly");
    await route.fulfill({
      status: 303,
      headers: { location: "https://accept.paymob.com/api/acceptance/iframes/999" },
    });
    return;
  }
  const contentType = req.headers()["content-type"];
  const bodyBuf = req.method() !== "GET" && req.method() !== "HEAD" ? req.postDataBuffer() : null;
  const upstream = await fetch(`${stub.origin}${incoming.pathname}${incoming.search}`, {
    method: req.method(),
    headers: {
      cookie: "muejam_test_session=valid",
      ...(contentType ? { "content-type": contentType } : {}),
    },
    ...(bodyBuf ? { body: new Uint8Array(bodyBuf) } : {}),
  });
  await route.fulfill({
    status: upstream.status,
    headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
    body: Buffer.from(await upstream.arrayBuffer()),
  });
}

async function setupContext(width = 1440, height = 900): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addCookies([{ name: "muejam_test_session", value: "valid", url: server.origin }]);
  await ctx.route("**/api/**", forwardApiRoute);
  await ctx.route("https://accept.paymob.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<html><body>Paymob stub</body></html>",
    });
  });
  return ctx;
}

async function dismissConsent(page: Page): Promise<void> {
  const decline = page.getByTestId("consent-decline");
  if (await decline.isVisible()) {
    await decline.click();
    await page.getByTestId("consent-banner").waitFor({ state: "hidden" });
  }
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
}

describe("T-068 billing funnel browser proof (offline EDGE_API_ORIGIN stub)", () => {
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

  it("proves /billing, Paymob 303 form submit, Arabic JSON manual receipt, topup guard & axe AA", async () => {
    stub.setMode("free");
    const ctx = await setupContext(1440, 900);
    const page = await ctx.newPage();
    await installViolationCollector(page);
    try {
      await page.goto(`${server.origin}/en/billing`, { waitUntil: "networkidle" });
      await page.getByTestId("billing-hub").waitFor({ state: "visible" });
      await dismissConsent(page);
      expect(await page.getByTestId("topup-cta-disabled").isDisabled()).toBe(true);
      await expectNoHorizontalOverflow(page);
      expect(await readViolations(page)).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);

      await page.getByTestId("plan-cta-creator_monthly").click();
      await page.getByTestId("checkout-view").waitFor({ state: "visible" });
      await page.getByTestId("manual-receipt-file").setInputFiles({
        name: "receipt.png",
        mimeType: "image/png",
        buffer: TINY_PNG_BYTES,
      });
      await page.getByTestId("manual-receipt-note").fill("تحويل بنكي رقم ١٢٣٤٥");
      await page.getByTestId("manual-receipt-submit").click();
      await page.getByTestId("manual-receipt-success").waitFor({ state: "visible" });
      expect(stub.lastManualBody()?.referenceNote).toBe("تحويل بنكي رقم ١٢٣٤٥");
      expect(typeof stub.lastManualBody()?.receiptBase64).toBe("string");

      await page.goto(`${server.origin}/en/checkout?product=topup_200`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("checkout-403-notice").waitFor({ state: "visible" });
      expect(await page.getByTestId("paymob-card-submit").isDisabled()).toBe(true);
      expect(await page.getByTestId("manual-receipt-unavailable").isVisible()).toBe(true);

      await page.goto(`${server.origin}/en/checkout?product=creator_monthly`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("paymob-card-submit").click();
      await page.waitForURL("https://accept.paymob.com/**");
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it("proves 409 active-sub guard, server-verified return polling & AR 360px layout", async () => {
    stub.setMode("paid");
    stub.setPaymentPollSequence(["pending", "paid"]);
    const ctx = await setupContext(360, 800);
    const page = await ctx.newPage();
    await installViolationCollector(page);
    try {
      await page.goto(`${server.origin}/ar/checkout?product=pro_monthly`, {
        waitUntil: "networkidle",
      });
      await dismissConsent(page);
      await page.getByTestId("checkout-409-notice").waitFor({ state: "visible" });
      expect(await page.getByTestId("paymob-card-submit").isDisabled()).toBe(true);
      await expectNoHorizontalOverflow(page);
      expect(await axeViolations(page)).toEqual([]);

      await page.goto(`${server.origin}/ar/subscription`, { waitUntil: "networkidle" });
      await page.getByTestId("subscription-view").waitFor({ state: "visible" });
      await expectNoHorizontalOverflow(page);

      await page.goto(`${server.origin}/ar/billing/success?amount=1&status=paid`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("return-status-paid").waitFor({ state: "visible", timeout: 10_000 });
      await expectNoHorizontalOverflow(page);
      expect(await readViolations(page)).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);

      await page.goto(`${server.origin}/ar/billing/cancel`, { waitUntil: "networkidle" });
      await page.getByTestId("return-status-cancelled").waitFor({ state: "visible" });
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it("shows calm exhausted state when payment stays pending beyond poll limit", async () => {
    stub.setMode("paid");
    stub.setPaymentPollSequence(["pending"]);
    const ctx = await setupContext(1440, 900);
    const page = await ctx.newPage();
    try {
      await page.goto(`${server.origin}/en/billing/success?amount=1&status=paid`, {
        waitUntil: "networkidle",
      });
      await page
        .getByTestId("return-status-exhausted")
        .waitFor({ state: "visible", timeout: 15_000 });
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it("shows failed state when latest server payment record failed", async () => {
    stub.setMode("paid");
    stub.setPaymentPollSequence(["failed"]);
    const ctx = await setupContext(1440, 900);
    const page = await ctx.newPage();
    try {
      await page.goto(`${server.origin}/en/billing/success?status=paid`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("return-status-failed").waitFor({ state: "visible", timeout: 10_000 });
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
