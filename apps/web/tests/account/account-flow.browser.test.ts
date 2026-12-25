import type { Browser, BrowserContext, Page } from "playwright-core";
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
import { type AccountEdgeStub, startAccountEdgeStub, TINY_PNG_BYTES } from "./account-edge-stub";

let stub: AccountEdgeStub;
let server: RunningServer;
let browser: Browser;

async function signedInContext(width = 1440, height = 900): Promise<BrowserContext> {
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

async function dismissConsentIfVisible(page: Page): Promise<void> {
  const decline = page.getByTestId("consent-decline");
  if (await decline.isVisible()) {
    await decline.click();
    await page.getByTestId("consent-banner").waitFor({ state: "hidden" });
  }
}

describe("T-067 Brand Kits, YouTube Manager & Settings flows (Playwright)", () => {
  beforeAll(async () => {
    stub = await startAccountEdgeStub();
    process.env.EDGE_API_ORIGIN = stub.origin;
    server = await startNextProduction({ EDGE_API_ORIGIN: stub.origin });
    browser = await launchBrowser();
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await stub?.close();
  });

  it("proves Brand Kits CRUD, binary PNG logo upload, Apply to Studio hard link & axe AA", async () => {
    stub.setUnavailableMode(false);
    const ctx = await signedInContext();
    const page = await ctx.newPage();
    await installViolationCollector(page);
    const tracker = trackPage(page);
    try {
      await page.goto(`${server.origin}/en/brand-kits`, { waitUntil: "networkidle" });
      await page.getByTestId("brand-kits-workspace").waitFor({ state: "visible" });
      await dismissConsentIfVisible(page);
      expect(await readViolations(page)).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);

      await page.getByRole("button", { name: "Create kit" }).click();
      const applyHref = await page.getByTestId("apply-brand-kit-studio").getAttribute("href");
      expect(applyHref).toMatch(/^\/en\/studio\?brandKitId=/);

      await page.getByTestId("brand-kit-logo-input").setInputFiles({
        name: "logo.png",
        mimeType: "image/png",
        buffer: TINY_PNG_BYTES,
      });
      await page.getByText("Logo uploaded.").waitFor({ state: "visible" });
      const imgSrc = await page.locator("img[src*='/logo?v=']").getAttribute("src");
      expect(imgSrc).toMatch(/\?v=1$/);

      await page.getByLabel("Kit name").fill("Cairo Studio v2");
      await page.getByRole("button", { name: "Save changes" }).click();
      await page.getByText("Brand kit saved.").waitFor({ state: "visible" });
      expect(await page.getByLabel("Kit name").inputValue()).toBe("Cairo Studio v2");
      expect(tracker.errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 30_000);

  it("proves YouTube OAuth guard (intercepted offline), error sanitization & disconnect dialog", async () => {
    stub.setUnavailableMode(false);
    const ctx = await signedInContext();
    const page = await ctx.newPage();
    let interceptedOAuthUrl = "";
    await ctx.route("https://accounts.google.com/**", async (route) => {
      interceptedOAuthUrl = route.request().url();
      await route.fulfill({ status: 200, contentType: "text/plain", body: "oauth-stub" });
    });
    try {
      await page.goto(`${server.origin}/en/youtube?error=toString`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("youtube-workspace").waitFor({ state: "visible" });
      await dismissConsentIfVisible(page);
      const wsText = (await page.getByTestId("youtube-workspace").textContent()) ?? "";
      expect(wsText).not.toContain("function toString");
      expect(wsText).toContain("Could not connect YouTube channel");
      expect(wsText).toContain("Muejam Channel");
      expect(wsText).toContain("Published");
      expect(page.url()).not.toContain("error=");
      expect(await axeViolations(page)).toEqual([]);

      const chCard = page.getByTestId("youtube-channel-UC_DEMO_123");
      await chCard.getByRole("button", { name: "Disconnect" }).click();
      await page.getByTestId("confirm-youtube-disconnect").click();
      await chCard.waitFor({ state: "hidden" });

      await page.getByRole("button", { name: "Connect YouTube channel" }).click();
      await page.waitForTimeout(300);
      expect(interceptedOAuthUrl).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    } finally {
      await ctx.close();
    }
  }, 30_000);

  it("proves /settings redirect, avatar binary upload, MFA enroll/verify, partial billing & AR 360px", async () => {
    stub.setUnavailableMode(false);
    const ctx = await signedInContext();
    const page = await ctx.newPage();
    try {
      await page.goto(`${server.origin}/en/settings`, { waitUntil: "networkidle" });
      expect(page.url()).toContain("/en/settings/profile");
      await dismissConsentIfVisible(page);
      expect(await axeViolations(page)).toEqual([]);
      await page.getByLabel("Display name").fill("Youssef Updated");
      await page.getByRole("button", { name: "Save profile" }).click();
      await page.getByText("Profile updated.").waitFor({ state: "visible" });
      await page.getByTestId("profile-avatar-input").setInputFiles({
        name: "avatar.png",
        mimeType: "image/png",
        buffer: TINY_PNG_BYTES,
      });
      await page.getByText("Avatar updated.").waitFor({ state: "visible" });
      expect(await page.getByTestId("profile-avatar-preview").getAttribute("src")).toContain(
        "?v=1",
      );

      await page.goto(`${server.origin}/en/settings/security`, { waitUntil: "networkidle" });
      const pwForm = page.getByTestId("password-change-form");
      await pwForm.getByLabel("Current password").fill("oldpass12345");
      await pwForm.getByLabel("New password (min 10 characters)").fill("short");
      await pwForm.getByLabel("Confirm new password").fill("short");
      await pwForm.getByRole("button", { name: "Update password" }).click();
      await pwForm.getByText(/at least 10/i).waitFor({ state: "visible" });
      await pwForm.getByLabel("New password (min 10 characters)").fill("StrongPass123!");
      await pwForm.getByLabel("Confirm new password").fill("StrongPass123!");
      await pwForm.getByRole("button", { name: "Update password" }).click();
      await pwForm.getByText("Password updated.").waitFor({ state: "visible" });
      expect(await pwForm.getByLabel("Current password").inputValue()).toBe("");

      await page.getByRole("button", { name: "Enable TOTP MFA" }).click();
      await page.getByText("JBSWY3DPEHPK3PXP", { exact: true }).waitFor({ state: "visible" });
      await page.getByLabel("6-digit verification code").fill("000000");
      await page.getByRole("button", { name: "Verify & activate" }).click();
      await page.getByText(/valid 6-digit/i).waitFor({ state: "visible" });
      await page.getByLabel("6-digit verification code").fill("123456");
      await page.getByRole("button", { name: "Verify & activate" }).click();
      await page.getByText("Two-factor authentication enabled.").waitFor({ state: "visible" });
      expect(await page.getByText("JBSWY3DPEHPK3PXP").count()).toBe(0);
      expect(await page.getByRole("button", { name: "Disable MFA" }).isDisabled()).toBe(true);

      await page.goto(`${server.origin}/en/settings/billing`, { waitUntil: "networkidle" });
      await page.getByTestId("billing-overview-view").waitFor({ state: "visible" });
      const billText = (await page.getByTestId("billing-overview-view").textContent()) ?? "";
      expect(billText).toContain("Creator");
      expect(billText).toContain("250");
      expect(billText).toContain("4 / 20");
      expect(await page.getByTestId("settings-upgrade-pricing").getAttribute("href")).toBe(
        "/en/pricing",
      );
      expect(await page.getByTestId("settings-payments-table").textContent()).toContain("499");
      expect(await page.getByTestId("settings-ledger-table").textContent()).toContain("voice");
    } finally {
      await ctx.close();
    }

    const arCtx = await signedInContext(360, 844);
    const arPage = await arCtx.newPage();
    try {
      await arPage.goto(`${server.origin}/ar/brand-kits`, { waitUntil: "networkidle" });
      await dismissConsentIfVisible(arPage);
      expect(await arPage.locator('html[lang="ar"][dir="rtl"]').count()).toBe(1);
      const overflow = await arPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "AR 360px overflow").toBeLessThanOrEqual(0);
      await arPage.getByTestId("mobile-more-trigger").click();
      expect(await arPage.locator("dialog[open] a[href='/ar/youtube']").count()).toBe(1);
      expect(await arPage.locator("dialog[open] a[href='/ar/settings']").count()).toBe(1);
      await arPage.goto(`${server.origin}/ar/settings/profile`, { waitUntil: "networkidle" });
      await arPage.getByTestId("profile-settings-view").waitFor({ state: "visible" });
      const profileOverflow = await arPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(profileOverflow, "AR 360px settings overflow").toBeLessThanOrEqual(0);
    } finally {
      await arCtx.close();
    }
  }, 45_000);

  it("renders truthful localized unavailable notices when backend returns 404", async () => {
    stub.setUnavailableMode(true);
    const ctx = await signedInContext();
    const page = await ctx.newPage();
    try {
      await page.goto(`${server.origin}/en/brand-kits`, { waitUntil: "networkidle" });
      await page.getByTestId("brand-kits-unavailable").waitFor({ state: "visible" });
      await page.goto(`${server.origin}/en/youtube`, { waitUntil: "networkidle" });
      await page.getByTestId("youtube-unavailable").waitFor({ state: "visible" });
    } finally {
      await ctx.close();
    }
  }, 30_000);
});
