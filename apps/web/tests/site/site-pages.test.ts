import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";

const ROUTES = [
  "/",
  "/recipes",
  "/pricing",
  "/privacy",
  "/terms",
  "/404",
  "/405",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
] as const;
const NOINDEX = new Set(["/404", "/405", "/sign-in", "/sign-up", "/forgot-password"]);
const JSON_LD_COUNTS: Readonly<Record<string, number>> = {
  "/": 4,
  "/recipes": 3,
  "/pricing": 3,
};
const BANNED_PUBLIC_COPY =
  /\b(early access|waitlist|founding creator pass|agency pilot|cutroom demo|preview build|coming soon|not connected|planned pricing|pre-launch)\b/i;

let server: TestPreviewServer;
let browser: Browser;

async function expectRoutePage(route: string): Promise<void> {
  const response = await fetch(`${server.origin}${route}`);
  expect(response.status, route).toBe(route === "/404" ? 404 : route === "/405" ? 405 : 200);
  expect(response.headers.get("cross-origin-opener-policy"), route).toBe(
    "same-origin-allow-popups",
  );
  expect(response.headers.get("cross-origin-embedder-policy"), route).toBeNull();
  const html = await response.text();
  expect(html, route).toContain('id="app-root"');
  expect(html.match(/id="app-root"/g) ?? [], route).toHaveLength(1);
  expect(html, route).not.toMatch(/\sstyle="/i);
  expect(html, route).not.toMatch(/<style\b/i);
  expect(html, route).toContain('id="app-root"');
  expect(html.replace(/<script[\s\S]*?<\/script>/gi, ""), route).not.toMatch(BANNED_PUBLIC_COPY);
  expect(html, route).toMatch(/<title>[^<]{10,}<\/title>/);
  expect(html, route).toMatch(/<meta name="description" content="[^"]{40,}"/);
  expect(html, route).toMatch(/<h1[\s>]/);
  const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1] ?? "";
  expect(canonical, route).toMatch(/^https:\/\/muejam\.com\//);
  const noindex = /<meta name="robots" content="[^"]*noindex/i.test(html);
  expect(noindex, route).toBe(NOINDEX.has(route));
  const jsonLdCount = (html.match(/application\/ld\+json/g) ?? []).length;
  expect(jsonLdCount, route).toBe(JSON_LD_COUNTS[route] ?? 2);
}

beforeAll(async () => {
  server = await startTestPreviewServer();
  browser = await chromium.launch({ channel: "chrome", headless: true });
}, 90_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe("Muejam site (prerender + hydration + auth shell)", () => {
  it("prerenders every public route with clean metadata, canonical, JSON-LD and no placeholders", async () => {
    for (const route of ROUTES) await expectRoutePage(route);
  });

  it("hydrates marketing pages, pricing toggle and auth validation without CSP or console errors", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    await page.route("**/api/auth/**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "null" }),
    );
    await page.addInitScript(() => {
      const target = window as unknown as { __csp: string[] };
      target.__csp = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        target.__csp.push(`${event.violatedDirective}:${event.blockedURI}`);
      });
    });

    await page.goto(`${server.origin}/`, { waitUntil: "networkidle" });
    expect(await page.locator("#hero-title").textContent()).toContain("Cut the dead air.");
    expect(await page.locator(".cutroom").count()).toBe(0);
    expect(await page.getByRole("link", { name: "Start editing" }).isVisible()).toBe(true);
    const visibleText = await page.locator("body").innerText();
    expect(visibleText).not.toMatch(BANNED_PUBLIC_COPY);

    await page.goto(`${server.origin}/pricing`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Annual/ }).click();
    await page.waitForFunction(
      () =>
        document.querySelector("[data-billing-root]")?.getAttribute("data-billing") === "annual",
    );

    await page.goto(`${server.origin}/sign-in`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Sign in" }).click();
    const alertBox = page.getByRole("alert").first();
    expect(await alertBox.isVisible()).toBe(true);
    expect(await alertBox.textContent()).toContain("Please check the form.");
    expect((await page.locator("#auth-email-error").textContent())?.length ?? 0).toBeGreaterThan(0);

    const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    expect(violations).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
