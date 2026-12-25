import type { Browser, Page } from "playwright-core";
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

let server: RunningServer;
let browser: Browser;

const AUTH_ROUTES = [
  "/en/sign-in",
  "/ar/sign-in",
  "/en/sign-up",
  "/ar/sign-up",
  "/en/forgot-password",
  "/ar/forgot-password",
  "/en/auth/reset-password?token=demo-token-123456",
  "/ar/auth/reset-password?token=demo-token-123456",
  "/en/auth/verify-email",
  "/ar/auth/verify-email?error=INVALID_TOKEN",
] as const;

const WIDTHS = [320, 375, 768, 1024, 1440] as const;

async function openTracked(
  path: string,
  width = 1280,
): Promise<{
  readonly page: Page;
  readonly errors: string[];
}> {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await installViolationCollector(page);
  const tracker = trackPage(page);
  const res = await page.goto(`${server.origin}${path}`, { waitUntil: "load" });
  expect(res?.status(), path).toBe(200);
  expect(res?.headers()["cache-control"], `${path} cache-control`).toContain("no-store");
  expect(res?.headers()["referrer-policy"], `${path} referrer-policy`).toBe("no-referrer");
  return { page, errors: tracker.errors };
}

async function assertRouteHealth(route: string): Promise<void> {
  const locale = route.startsWith("/ar") ? "ar" : "en";
  const dir = locale === "ar" ? "rtl" : "ltr";
  const { page, errors } = await openTracked(route, 1280);
  expect(await page.locator("html").getAttribute("lang"), route).toBe(locale);
  expect(await page.locator("html").getAttribute("dir"), route).toBe(dir);
  expect(await page.locator("main").count(), route).toBe(1);
  expect(await page.locator("h1").count(), route).toBe(1);
  const styleNodes = await page.evaluate(() =>
    [...document.querySelectorAll("[style]")].map((el) => ({
      tag: el.tagName,
      id: el.id,
      className: el.getAttribute("class"),
      style: el.getAttribute("style"),
    })),
  );
  const appStyleNodes = styleNodes.filter(
    (node) => node.tag !== "NEXT-ROUTE-ANNOUNCER" && node.id !== "__next-route-announcer__",
  );
  expect(appStyleNodes, `${route} app [style] nodes`).toEqual([]);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflow, `${route} overflow @ ${width}px`).toBe(false);
  }

  const serious = (await axeViolations(page)).filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(serious, `${route} axe`).toEqual([]);
  expect(await readViolations(page), `${route} CSP`).toEqual([]);
  expect(errors, `${route} console/page errors`).toEqual([]);
  await page.close();
}

describe("T-062 auth browser flows, a11y, CSP, RTL, and system pages", () => {
  beforeAll(async () => {
    server = await startNextProduction();
    browser = await launchBrowser();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("renders all auth routes in EN and AR with zero CSP violations, console errors, axe failures, or overflow", async () => {
    for (const route of AUTH_ROUTES) await assertRouteHealth(route);
  }, 120_000);

  it("supports sign-in validation, password toggle, rate-limit, httpOnly cookies, and safe redirect", async () => {
    const { page, errors } = await openTracked("/en/sign-in?next=%2Fen%2Fstudio");
    let attempts = 0;
    await page.route("**/api/auth/sign-in/email", async (route) => {
      attempts += 1;
      if (attempts === 1) {
        await route.fulfill({
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "30" },
          body: JSON.stringify({ code: "TOO_MANY_REQUESTS", message: "Slow down" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "muejam.session_token=test-session; Path=/; HttpOnly; SameSite=Lax",
        },
        body: JSON.stringify({ user: { id: "u1", email: "creator@example.com" } }),
      });
    });

    // Empty submit focuses email field
    await page.getByTestId("auth-submit").click();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("signin-email");

    // Password visibility toggle
    const pwd = page.getByTestId("auth-password");
    expect(await pwd.getAttribute("type")).toBe("password");
    await page.getByRole("button", { name: "Show password" }).click();
    expect(await pwd.getAttribute("type")).toBe("text");
    await page.getByRole("button", { name: "Hide password" }).click();
    expect(await pwd.getAttribute("type")).toBe("password");

    // Rate-limit message displays Retry-After seconds
    await page.getByTestId("auth-email").fill("creator@example.com");
    await pwd.fill("StrongPassword123");
    await page.getByTestId("auth-submit").click();
    await page.getByTestId("auth-error").waitFor({ state: "visible" });
    expect(await page.getByTestId("auth-error").textContent()).toContain("30");

    // Check auth-page console errors before leaving for Studio (which hits separate API/WASM routes)
    const authErrors = errors.filter((msg) => !msg.includes("429 (Too Many Requests)"));
    expect(authErrors).toEqual([]);

    // Successful sign-in hard-navigates to Studio with crossOriginIsolated=true and clean storage
    await page.getByTestId("auth-submit").click();
    await page.waitForURL(`${server.origin}/en/studio`);
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    const storageKeys = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
    }));
    expect(storageKeys.local).toEqual([]);
    expect(storageKeys.session).toEqual([]);
    await page.close();
  }, 60_000);

  it("strips reset token from URL after mount while still submitting it, and rejects auth loop redirects", async () => {
    const { page } = await openTracked("/en/auth/reset-password?token=secret-reset-token-99");
    await page.waitForFunction(() => !window.location.search.includes("token="));
    let capturedToken = "";
    await page.route("**/api/auth/reset-password", async (route) => {
      const body = route.request().postDataJSON() as { token?: string };
      capturedToken = body.token ?? "";
      await route.fulfill({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: true }),
      });
    });

    await page.getByTestId("reset-password-input").fill("NewLongPassword9");
    await page.getByTestId("reset-confirm-input").fill("NewLongPassword9");
    await page.getByTestId("reset-submit").click();
    await page.getByTestId("reset-success").waitFor({ state: "visible" });
    expect(capturedToken).toBe("secret-reset-token-99");
    await page.close();

    // Open redirect / loop falls back cleanly
    const { page: signInPage } = await openTracked("/en/sign-in?next=%2F%2Fevil.example");
    const signUpHref = await signInPage
      .locator('a[href*="/en/sign-up"]')
      .first()
      .getAttribute("href");
    expect(signUpHref).not.toContain("evil.example");
    await signInPage.close();
  }, 60_000);

  it("handles verify-email expired state, OTP resend cooldown, and returns HTTP 405 on POST document routes", async () => {
    const { page } = await openTracked("/ar/auth/verify-email?error=INVALID_TOKEN");
    expect(await page.getByTestId("verify-link-error").isVisible()).toBe(true);
    await page.route("**/api/auth/send-otp", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sent: true }),
      });
    });
    await page.getByTestId("verify-email").fill("creator@example.com");
    await page.getByTestId("verify-resend").click();
    await page.getByTestId("verify-code-sent").waitFor({ state: "visible" });
    expect(await page.getByTestId("verify-resend").isDisabled()).toBe(true);
    await page.close();

    const postRes = await fetch(`${server.origin}/en/sign-in`, { method: "POST" });
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get("allow")).toBe("GET, HEAD");
    expect(postRes.headers.get("cache-control")).toBe("no-store");

    const notFoundRes = await fetch(`${server.origin}/en/does-not-exist-t062`);
    expect(notFoundRes.status).toBe(404);
  }, 60_000);

  it("proves sign-up duplicate/success, forgot-password, OTP verify, protected redirect round-trip, and HttpOnly cookie integrity", async () => {
    // 1) Sign-up validation, duplicate email 422, then success -> verify-sent card
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    let signUpCalls = 0;
    await page.route("**/api/auth/sign-up/email", async (route) => {
      signUpCalls += 1;
      if (signUpCalls === 1) {
        await route.fulfill({
          status: 422,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: "USER_ALREADY_EXISTS", message: "Exists" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ user: { id: "u2", email: "new@example.com" } }),
      });
    });
    await page.goto(`${server.origin}/en/sign-up`, { waitUntil: "load" });
    await page.getByTestId("auth-email").fill("new@example.com");
    await page.getByTestId("auth-password").fill("StrongPass123");
    await page.getByTestId("auth-confirm-password").fill("StrongPass123");
    await page.getByTestId("auth-submit").click();
    await page.getByTestId("auth-error").waitFor({ state: "visible" });
    await page.getByTestId("auth-submit").click();
    await page.getByTestId("auth-success").waitFor({ state: "visible" });

    // 2) Forgot-password submit (anti-enumeration) + verify-email OTP submit
    await page.route("**/api/auth/request-password-reset", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: true }),
      });
    });
    await page.goto(`${server.origin}/en/forgot-password`, { waitUntil: "load" });
    await page.getByTestId("forgot-email").fill("new@example.com");
    await page.getByTestId("forgot-submit").click();
    await page.getByTestId("forgot-notice").waitFor({ state: "visible" });

    await page.route("**/api/auth/verify-otp", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ verified: true }),
      });
    });
    await page.goto(`${server.origin}/en/auth/verify-email`, { waitUntil: "load" });
    await page.getByTestId("verify-email").fill("new@example.com");
    await page.getByTestId("verify-code").fill("123456");
    await page.getByTestId("verify-submit").click();
    await page.getByTestId("verify-success").waitFor({ state: "visible" });

    // 3) Unauthenticated protected route redirect round-trip (/en/projects -> /en/login -> /en/sign-in)
    const unauthLoginRes = await fetch(`${server.origin}/en/login?next=%2Fen%2Fprojects`, {
      redirect: "manual",
    });
    expect(unauthLoginRes.headers.get("cache-control")).toBe("private, no-store");
    expect([302, 307, 308]).toContain(unauthLoginRes.status);
    expect(unauthLoginRes.headers.get("location")).toContain("/en/sign-in?next=%2Fen%2Fprojects");

    await page.route("**/api/auth/sign-in/email", async (route) => {
      await route.fulfill({
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "muejam.session_token=http-only-probe; Path=/; HttpOnly; SameSite=Lax",
        },
        body: JSON.stringify({ user: { id: "u2", email: "new@example.com" } }),
      });
    });
    await page.goto(`${server.origin}/en/projects`, { waitUntil: "load" });
    await page.waitForURL(`${server.origin}/en/sign-in?next=%2Fen%2Fprojects`);
    const postAuthRequests: string[] = [];
    page.on("request", (req) => {
      if (req.isNavigationRequest()) postAuthRequests.push(new URL(req.url()).pathname);
    });
    await page.getByTestId("auth-email").fill("new@example.com");
    await page.getByTestId("auth-password").fill("StrongPass123");
    await page.getByTestId("auth-submit").click();
    await page.waitForFunction(() => document.readyState === "complete");
    await page.waitForTimeout(300);
    expect(postAuthRequests).toContain("/en/projects");

    // 4) HttpOnly cookie stays hidden from document.cookie and survives cross-surface navigation
    expect(await page.evaluate(() => document.cookie)).not.toContain("muejam.session_token");
    await page.goto(`${server.origin}/en`, { waitUntil: "load" });
    await page.goto(`${server.origin}/en/studio`, { waitUntil: "load" });
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    const jar = await context.cookies(server.origin);
    const sessionCookie = jar.find((c) => c.name === "muejam.session_token");
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.value).toBe("http-only-probe");
    await context.close();
  }, 60_000);
});
