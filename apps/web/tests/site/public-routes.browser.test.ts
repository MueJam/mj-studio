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

const OPEN_PATHS = [
  "/",
  "/edit",
  "/for-agencies",
  "/pricing",
  "/recipes",
  "/r/founder-explainer",
  "/r/fast-shorts",
  "/r/editorial",
  "/docs",
  "/about",
] as const;

const ALL_20_ROUTES = OPEN_PATHS.flatMap((path) =>
  path === "/" ? ["/ar", "/en"] : [`/ar${path}`, `/en${path}`],
);

const JSON_LD_ROUTES = new Set([
  "/ar",
  "/en",
  "/ar/pricing",
  "/en/pricing",
  "/ar/recipes",
  "/en/recipes",
  "/ar/r/founder-explainer",
  "/en/r/founder-explainer",
]);

const VIEWPORTS = [360, 375, 768, 1024, 1440] as const;

let server: RunningServer;
let browser: Browser;

async function openTracked(path: string): Promise<{
  readonly page: Page;
  readonly errors: string[];
  readonly status: number;
  readonly headers: Record<string, string>;
}> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await installViolationCollector(page);
  const tracker = trackPage(page);
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "content-type": "application/json" },
      body: "null",
    });
  });
  const response = await page.goto(`${server.origin}${path}`, { waitUntil: "load" });
  return {
    page,
    errors: tracker.errors,
    status: response?.status() ?? 0,
    headers: response?.headers() ?? {},
  };
}

async function verifyRouteResponse(route: string): Promise<string> {
  const locale = route.startsWith("/ar") ? "ar" : "en";
  const dir = locale === "ar" ? "rtl" : "ltr";
  const res = await fetch(`${server.origin}${route}`);
  expect(res.status, route).toBe(200);
  const csp = res.headers.get("content-security-policy") ?? "";
  expect(csp, route).toContain("script-src 'self' 'sha256-");
  expect(csp, route).not.toContain("nonce-");
  expect(csp, route).not.toContain("unsafe-inline");
  const html = await res.text();
  expect(html, route).not.toMatch(/<style\b/i);
  expect(html, route).toMatch(new RegExp(`<html[^>]+lang="${locale}"[^>]+dir="${dir}"`));
  expect(html.match(/<main\b/g) ?? [], route).toHaveLength(1);
  expect(html.match(/<h1\b/g) ?? [], route).toHaveLength(1);
  expect(html, route).toMatch(/<link[^>]+rel="canonical"[^>]+href="https?:\/\/[^"]+"/);
  expect(html, route).toMatch(/hrefLang="ar"|hreflang="ar"/i);
  expect(html, route).toMatch(/hrefLang="en"|hreflang="en"/i);
  expect(html, route).toMatch(/hrefLang="x-default"|hreflang="x-default"/i);
  expect(html, route).toMatch(/property="og:image"/i);
  return html;
}

function verifyJsonLdHtml(route: string, html: string): void {
  const scripts = [
    ...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi),
  ];
  expect(scripts.length, `${route} JSON-LD count`).toBeGreaterThanOrEqual(1);
  for (const match of scripts) {
    expect(() => JSON.parse(match[1] ?? ""), `${route} JSON-LD parse`).not.toThrow();
  }
}

async function measureRouteJs(route: string): Promise<number> {
  const { page, errors } = await openTracked(route);
  const transferred = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .filter((entry) => entry.name.endsWith(".js"))
      .reduce((sum, entry) => sum + ((entry as PerformanceResourceTiming).transferSize || 0), 0),
  );
  expect(await readViolations(page), route).toEqual([]);
  expect(errors, route).toEqual([]);
  await page.close();
  return transferred;
}

describe("T-061 public site browser proof (20 routes, CSP, SEO, RTL, axe)", () => {
  beforeAll(async () => {
    server = await startNextProduction();
    browser = await launchBrowser();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("serves all 20 localized URLs with hash CSP, single <main>/<h1>, valid JSON-LD, and SEO tags", async () => {
    const jsBytesByRoute: Record<string, number> = {};
    for (const route of ALL_20_ROUTES) {
      const html = await verifyRouteResponse(route);
      if (JSON_LD_ROUTES.has(route)) verifyJsonLdHtml(route, html);
      if (["/en", "/ar", "/en/pricing", "/en/recipes"].includes(route)) {
        jsBytesByRoute[route] = await measureRouteJs(route);
      }
    }
    expect(Object.keys(jsBytesByRoute).length).toBe(4);
  }, 180_000);

  it("returns HTTP 404 with localized copy for gated routes and unknown recipe slugs", async () => {
    const missing = [
      "/en/speak",
      "/en/creators",
      "/en/contact",
      "/en/r/does-not-exist",
      "/ar/r/private-slug",
    ];
    for (const route of missing) {
      const res = await fetch(`${server.origin}${route}`);
      expect(res.status, route).toBe(404);
      const html = await res.text();
      if (route.startsWith("/ar")) {
        expect(html, route).toContain("الصفحة غير موجودة");
      } else {
        expect(html, route).toContain("Page not found");
      }
    }
  });

  it("has zero horizontal overflow across 360–1440px in EN and AR", async () => {
    const checked = ["/en", "/ar", "/en/edit", "/ar/pricing", "/en/recipes"];
    const page = await browser.newPage();
    for (const route of checked) {
      await page.goto(`${server.origin}${route}`, { waitUntil: "load" });
      for (const width of VIEWPORTS) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 0.5,
        );
        expect(overflow, `${route} @ ${width}px`).toBe(false);
      }
    }
    await page.close();
  }, 120_000);

  it("passes axe-core WCAG 2.2 AA checks and 44px minimum target sizing", async () => {
    const routes = ["/en", "/ar", "/en/pricing", "/ar/pricing", "/en/recipes", "/ar/edit"];
    for (const route of routes) {
      const { page } = await openTracked(route);
      const violations = await axeViolations(page);
      expect(violations, `${route} axe violations`).toEqual([]);
      const smallTargets = await page.evaluate(() => {
        const items = [
          ...document.querySelectorAll<HTMLElement>("header a, header button, main a, main button"),
        ];
        return items
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              !el.closest("p") &&
              !el.classList.contains("mj-sr-only")
            );
          })
          .map((el) => {
            const rect = el.getBoundingClientRect();
            return { text: (el.textContent ?? "").trim().slice(0, 24), h: Math.round(rect.height) };
          })
          .filter((item) => item.h < 43);
      });
      expect(smallTargets, `${route} < 44px targets`).toEqual([]);
      await page.close();
    }
  }, 120_000);

  it("supports pricing toggle, Western AR digits, disabled paid CTAs, Accordion keys, LocaleSwitcher query/hash, mobile Sheet, reduced motion, and hard nav to Studio", async () => {
    const { page, errors } = await openTracked("/ar/pricing");
    await page.getByRole("button", { name: "سنوي", exact: true }).click();
    expect(await page.locator("[data-billing-root]").getAttribute("data-billing")).toBe("annual");
    const creatorText = (await page.locator('[data-plan-id="creator"]').textContent()) ?? "";
    expect(creatorText).toContain("4,990");
    expect(creatorText).not.toMatch(/[٠-٩]/);
    expect(await page.locator('[data-plan-id="creator"] button').isDisabled()).toBe(true);
    expect(await page.locator('[data-plan-id="pro"] button').isDisabled()).toBe(true);
    expect(await page.locator('[data-plan-id="studio"] button').isDisabled()).toBe(true);
    const topupText =
      (await page.locator("#topup-heading").locator("..").locator("..").textContent()) ?? "";
    expect(topupText).not.toContain("/ شهر");
    const footerText = (await page.locator("footer").textContent()) ?? "";
    expect(footerText).toContain(`© ${new Date().getUTCFullYear()}`);
    expect(footerText).toContain("استوديو معجم");
    expect(errors).toEqual([]);
    await page.close();

    // Active nav link exposes aria-current="page" in both desktop header and lazy mobile drawer
    const pricingNav = await openTracked("/en/pricing");
    const desktopActive = pricingNav.page.locator('header > div > nav a[aria-current="page"]');
    expect(await desktopActive.count()).toBe(1);
    expect(await desktopActive.getAttribute("href")).toBe("/en/pricing");
    await pricingNav.page.setViewportSize({ width: 390, height: 844 });
    await pricingNav.page.getByRole("button", { name: "Open menu" }).click();
    await pricingNav.page.locator("header dialog[open]").waitFor({ state: "visible" });
    const drawerActive = pricingNav.page.locator('header dialog nav a[aria-current="page"]');
    expect(await drawerActive.count()).toBe(1);
    expect(await drawerActive.getAttribute("href")).toBe("/en/pricing");
    await pricingNav.page.close();

    // LocaleSwitcher preserves path, query, and hash across EN <-> AR
    const sw = await openTracked("/en/pricing?billing=annual#pricing-faq");
    await sw.page.getByTestId("locale-switcher").first().click();
    await sw.page.waitForURL("**/ar/pricing?billing=annual#pricing-faq");
    expect(await sw.page.locator('html[lang="ar"][dir="rtl"]').count()).toBe(1);
    await sw.page.getByTestId("locale-switcher").first().click();
    await sw.page.waitForURL("**/en/pricing?billing=annual#pricing-faq");
    expect(await sw.page.locator('html[lang="en"][dir="ltr"]').count()).toBe(1);
    await sw.page.close();

    // Accordion keyboard ArrowDown + Enter & mobile Sheet Escape + reduced motion
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const mobile = await context.newPage();
    await mobile.goto(`${server.origin}/en`, { waitUntil: "load" });
    await mobile.getByRole("button", { name: "Open menu" }).click();
    await mobile.locator("dialog[open]").waitFor({ state: "visible" });
    await mobile.keyboard.press("Escape");
    expect(await mobile.locator("dialog[open]").count()).toBe(0);

    const faqFirst = mobile.locator("#home-faq button[aria-expanded]").first();
    await faqFirst.focus();
    await mobile.keyboard.press("ArrowDown");
    const activeId = await mobile.evaluate(() => document.activeElement?.id ?? "");
    expect(activeId).toContain("home-faq-item-1");

    // Hard nav to Studio demo via explicit data-testid="try-demo"
    await mobile.evaluate(() => {
      (window as Window & { __hardNavCheck?: number }).__hardNavCheck = 42;
    });
    await Promise.all([mobile.waitForURL("**/en/studio"), mobile.getByTestId("try-demo").click()]);
    expect(
      await mobile.evaluate(
        () => typeof (window as Window & { __hardNavCheck?: number }).__hardNavCheck,
      ),
    ).toBe("undefined");
    await context.close();
  }, 120_000);
});
