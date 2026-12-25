import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "../design-system/design-system-browser-helpers";
import { freePort, startNextDev } from "../routes/next-foundation-helpers";

interface StubControl {
  mode: "ok" | "outage";
  logoutStatus: 200 | 500;
}

const stubControl: StubControl = { mode: "ok", logoutStatus: 200 };

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function handleLogoutStub(res: ServerResponse): void {
  const ok = stubControl.logoutStatus === 200;
  const headers: Record<string, string> = { "content-type": "application/json; charset=utf-8" };
  if (ok) {
    headers["set-cookie"] = "muejam_test_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax";
  }
  res.writeHead(stubControl.logoutStatus, headers);
  res.end(JSON.stringify({ success: ok }));
}

function handleStub(req: IncomingMessage, res: ServerResponse): void {
  const url = req.url ?? "/";
  const cookie = String(req.headers.cookie ?? "");
  if (url.startsWith("/api/auth/me")) {
    if (stubControl.mode === "outage") {
      sendJson(res, 503, { error: "unavailable" });
      return;
    }
    if (!cookie.includes("muejam_test_session=valid")) {
      sendJson(res, 401, {});
      return;
    }
    sendJson(res, 200, {
      user: {
        id: "user-1",
        email: "creator@muejam.com",
        displayName: "Youssef",
        avatarUrl: null,
        mfaEnabled: false,
        roles: ["user"],
      },
    });
    return;
  }
  if (url.startsWith("/api/auth/logout") && req.method === "POST") {
    handleLogoutStub(res);
    return;
  }
  if (url.startsWith("/api/projects")) {
    sendJson(res, 200, { projects: [] });
    return;
  }
  sendJson(res, 404, {});
}

let stubOrigin = "";
let stubServer: ReturnType<typeof createServer>;
let appServer: Awaited<ReturnType<typeof startNextDev>>;

describe("T-064 workspace shell browser proof (offline EDGE_API_ORIGIN stub)", () => {
  beforeAll(async () => {
    const port = await freePort();
    stubServer = createServer(handleStub);
    await new Promise<void>((resolve) => stubServer.listen(port, "127.0.0.1", resolve));
    stubOrigin = `http://127.0.0.1:${port}`;
    appServer = await startNextDev({ EDGE_API_ORIGIN: stubOrigin });
  }, 60_000);

  afterAll(async () => {
    await appServer?.close();
    await new Promise<void>((resolve) => stubServer?.close(() => resolve()));
  });

  it("redirects unauthenticated visitors to canonical /{locale}/sign-in and avoids loop on 503", async () => {
    stubControl.mode = "ok";
    const unauthEn = await fetch(`${appServer.origin}/en/projects`, { redirect: "manual" });
    expect([302, 303, 307, 308]).toContain(unauthEn.status);
    expect(unauthEn.headers.get("location")).toContain("/en/sign-in?next=");

    const unauthAr = await fetch(`${appServer.origin}/ar/projects`, { redirect: "manual" });
    expect([302, 303, 307, 308]).toContain(unauthAr.status);
    expect(unauthAr.headers.get("location")).toContain("/ar/sign-in?next=");

    stubControl.mode = "outage";
    const outage = await fetch(`${appServer.origin}/en/projects`, {
      headers: { cookie: "muejam_test_session=valid" },
      redirect: "manual",
    });
    expect(outage.status).toBe(200);
    const html = await outage.text();
    expect(html).toContain("Something went wrong");
    expect(outage.headers.get("location")).toBeNull();
    stubControl.mode = "ok";
  }, 30_000);

  it("passes 1440px & 360px EN/AR layout, palette, logout 500/200, noindex & axe", async () => {
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await ctx.addCookies([
        { name: "muejam_test_session", value: "valid", url: appServer.origin },
      ]);
      const page = await ctx.newPage();

      await page.goto(`${appServer.origin}/en/projects`, { waitUntil: "networkidle" });
      expect(await page.locator("main").count()).toBe(1);
      expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain(
        "noindex",
      );
      expect(await page.locator('link[rel="alternate"][hreflang]').count()).toBe(0);
      expect(await page.getByTestId("edge-viewer").textContent()).toContain("Youssef");
      expect(await page.locator('[data-testid="workspace-locale-switcher"]:visible').count()).toBe(
        1,
      );
      expect(await page.locator('[data-testid="command-palette-trigger"]:visible').count()).toBe(1);
      expect(await page.getByTestId("sidebar-open-studio").getAttribute("href")).toBe("/en/studio");

      // Command palette keyboard + logout error (500) + Escape restore focus
      await page.getByTestId("command-palette-trigger").focus();
      await page.keyboard.press("Control+k");
      const input = page.getByTestId("command-palette-input");
      await input.waitFor({ state: "visible" });
      await page.keyboard.press("ArrowDown");
      expect(await input.getAttribute("aria-activedescendant")).toBeTruthy();

      stubControl.logoutStatus = 500;
      await input.fill("Sign out");
      await page.keyboard.press("Enter");
      await page.getByText("Could not sign out at the moment").waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await input.waitFor({ state: "hidden" });
      expect(
        await page
          .getByTestId("command-palette-trigger")
          .evaluate((el) => document.activeElement === el),
      ).toBe(true);

      // Mobile 360px AR RTL overflow + bottom nav tap target check
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`${appServer.origin}/ar/projects`, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);
      await page.getByTestId("workspace-bottom-nav").waitFor({ state: "visible" });
      const box = await page.getByTestId("mobile-more-trigger").boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

      // Axe accessibility check on 1440px AR (strict zero critical/serious)
      await page.setViewportSize({ width: 1440, height: 900 });
      const violations = await axeViolations(page);
      expect(violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual(
        [],
      );

      // Logout 200 hard-redirect to canonical /{locale}/sign-in
      stubControl.logoutStatus = 200;
      await page.keyboard.press("Control+k");
      await input.waitFor({ state: "visible" });
      await input.fill("تسجيل الخروج");
      await page.keyboard.press("Enter");
      await page.waitForURL("**/ar/sign-in");
    } finally {
      await browser.close();
    }
  }, 60_000);
});
