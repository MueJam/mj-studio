import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "./preview-server";

interface CspViolation {
  readonly violatedDirective: string;
  readonly blockedURI: string;
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
    __spaMarker?: number;
  }
}

let server: TestPreviewServer;
let browser: Browser;

function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function installViolationCollector(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations?.push({
        violatedDirective: event.violatedDirective,
        blockedURI: event.blockedURI,
      });
    });
  });
}

async function readCspViolations(page: Page): Promise<CspViolation[]> {
  return await page.evaluate(() => window.__cspViolations ?? []);
}

describe("real-browser crossOriginIsolated proof on dual HTML documents", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("proves self.crossOriginIsolated === true on /studio/* and false on /auth|/billing", async () => {
    const page = await browser.newPage();
    const errors = watchPageErrors(page);
    await installViolationCollector(page);
    await page.route("**/api/usage**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          availableCredits: 0,
          reservedCredits: 0,
          planTier: "free",
          entries: [],
        }),
      }),
    );
    await page.route("**/api/auth/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Creator",
            email: "creator@example.com",
            emailVerified: true,
            createdAt: "2026-12-24T00:00:00.000Z",
            updatedAt: "2026-12-24T00:00:00.000Z",
          },
          session: {
            id: "22222222-2222-4222-8222-222222222222",
            token: "test-session",
            userId: "11111111-1111-4111-8111-111111111111",
            expiresAt: "2027-01-24T00:00:00.000Z",
            createdAt: "2026-12-24T00:00:00.000Z",
            updatedAt: "2026-12-24T00:00:00.000Z",
          },
        }),
      }),
    );

    const studioResponse = await page.goto(`${server.origin}/studio/workspace`, {
      waitUntil: "load",
    });
    expect(studioResponse?.status()).toBe(200);
    expect(studioResponse?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(studioResponse?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe("function");
    expect(await page.locator('main[data-document="studio"]').count()).toBe(1);
    expect(await readCspViolations(page)).toEqual([]);
    expect(errors).toEqual([]);

    const authResponse = await page.goto(`${server.origin}/auth/login`, { waitUntil: "load" });
    expect(authResponse?.status()).toBe(200);
    expect(authResponse?.headers()["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);
    expect(await page.locator('main[data-document="app"]').count()).toBe(1);
    expect(await readCspViolations(page)).toEqual([]);
    expect(errors).toEqual([]);

    await page.evaluate(() => {
      window.__spaMarker = 1;
    });
    await page.getByTestId("go-studio").click();
    await page.waitForURL((url) => url.pathname === "/studio");
    expect(await page.evaluate(() => typeof window.__spaMarker)).toBe("undefined");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    expect(await page.locator('main[data-document="studio"]').count()).toBe(1);
    expect(await readCspViolations(page)).toEqual([]);
    expect(errors).toEqual([]);

    const billingResponse = await page.goto(`${server.origin}/billing/checkout`, {
      waitUntil: "load",
    });
    expect(billingResponse?.status()).toBe(200);
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);
    expect(billingResponse?.headers()["content-security-policy"]).toContain(
      "form-action 'self' https://accept.paymob.com",
    );
    expect(await readCspViolations(page)).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
