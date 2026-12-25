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

interface RecordedIngest {
  readonly url: string;
  readonly body: Record<string, unknown>;
}

async function openTracked(
  path: string,
  options: { readonly gpc?: boolean } = {},
): Promise<{
  readonly page: Page;
  readonly errors: string[];
  readonly ingestCalls: RecordedIngest[];
  readonly thirdPartyCalls: string[];
  readonly failed404s: string[];
}> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (options.gpc) {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "globalPrivacyControl", {
        value: true,
        configurable: true,
      });
    });
  }
  const page = await context.newPage();
  await installViolationCollector(page);
  const tracker = trackPage(page);
  const ingestCalls: RecordedIngest[] = [];
  const thirdPartyCalls: string[] = [];

  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "content-type": "application/json" },
      body: "null",
    });
  });
  await page.route("**/ingest/**", async (route) => {
    const req = route.request();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    ingestCalls.push({ url: req.url(), body: parsed });
    await route.fulfill({ status: 204 });
  });
  const failed404s: string[] = [];
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("posthog.com")) thirdPartyCalls.push(url);
  });
  page.on("response", (res) => {
    if (res.status() === 404) failed404s.push(res.url());
  });

  await page.goto(`${server.origin}${path}`, { waitUntil: "load" });
  return { page, errors: tracker.errors, ingestCalls, thirdPartyCalls, failed404s };
}

describe("T-063 consent banner, GPC, key-free /ingest/* proxy, and a11y", () => {
  beforeAll(async () => {
    server = await startNextProduction();
    browser = await launchBrowser();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("emits zero requests/cookies before consent, passes axe/RTL/320-1440px, and remembers decline", async () => {
    for (const locale of ["en", "ar"] as const) {
      const { page, errors, ingestCalls, thirdPartyCalls, failed404s } = await openTracked(
        `/${locale}`,
      );
      await page.getByTestId("consent-banner").waitFor({ state: "visible" });
      expect(ingestCalls).toEqual([]);
      expect(thirdPartyCalls).toEqual([]);
      expect(await page.evaluate(() => document.cookie)).toBe("");

      for (const width of [320, 375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        );
        expect(overflow, `${locale} overflow @ ${width}px`).toBe(false);
      }

      const serious = (await axeViolations(page)).filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(serious, `${locale} axe`).toEqual([]);
      expect(await readViolations(page), `${locale} CSP`).toEqual([]);
      expect(failed404s, `${locale} 404s`).toEqual([]);
      expect(errors, `${locale} errors`).toEqual([]);

      await page.getByTestId("consent-decline").click();
      await page.getByTestId("consent-banner").waitFor({ state: "hidden" });
      await page.reload({ waitUntil: "load" });
      expect(await page.getByTestId("consent-banner").count()).toBe(0);
      expect(ingestCalls).toEqual([]);
      expect(await page.evaluate(() => document.cookie)).toContain(
        "muejam_consent=v1:denied:banner",
      );
      await page.context().close();
    }
  }, 90_000);

  it("honors Global Privacy Control by default and supports explicit Preferences opt-in and revoke", async () => {
    const { page, ingestCalls, thirdPartyCalls } = await openTracked("/en", { gpc: true });
    expect(await page.getByTestId("consent-banner").count()).toBe(0);
    expect(ingestCalls).toEqual([]);
    expect(thirdPartyCalls).toEqual([]);
    expect(await page.evaluate(() => document.cookie)).toBe("");

    // Open preferences via footer trigger -> shows GPC notice + switch off
    await page.getByTestId("consent-prefs-trigger").click();
    await page.getByTestId("consent-gpc-notice").waitFor({ state: "visible" });
    expect(await page.getByTestId("consent-switch").getAttribute("aria-checked")).toBe("false");

    // Keyboard toggle ON + Save -> sends key-free consent_changed
    await page.getByTestId("consent-switch").click();
    expect(await page.getByTestId("consent-switch").getAttribute("aria-checked")).toBe("true");
    await page.getByTestId("consent-save").click();
    await page.waitForFunction(() =>
      document.cookie.includes("muejam_consent=v1:granted:preferences"),
    );
    await page.waitForTimeout(200);
    expect(ingestCalls).toHaveLength(1);
    expect(ingestCalls[0]?.body.event).toBe("consent_changed");
    expect("api_key" in (ingestCalls[0]?.body ?? {})).toBe(false);
    const props = ingestCalls[0]?.body.properties as Record<string, unknown>;
    expect(props.$disable_session_recording).toBe(true);
    expect(props.$autocapture).toBe(false);

    // Revoke -> clears ph_* cookies and emits ZERO additional network requests
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noDocumentCookie: seeds a legacy ph_* cookie to verify revocation clears it
      document.cookie = "ph_probe=legacy; Path=/; SameSite=Lax";
    });
    await page.getByTestId("consent-prefs-trigger").click();
    await page.getByTestId("consent-switch").click();
    await page.getByTestId("consent-save").click();
    await page.waitForTimeout(200);
    expect(ingestCalls).toHaveLength(1);
    const cookies = await page.evaluate(() => document.cookie);
    expect(cookies).toContain("muejam_consent=v1:denied:preferences");
    expect(cookies).not.toContain("ph_probe=");
    await page.context().close();
  }, 60_000);

  it("bypasses proxy.ts 405 for POST /ingest/*, blocks replay paths (404), and rejects GET /ingest/* (405)", async () => {
    const getRes = await fetch(`${server.origin}/ingest/capture/`);
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("allow")).toBe("POST");

    const replayRes = await fetch(`${server.origin}/ingest/s/`, {
      method: "POST",
      headers: { origin: server.origin, "content-type": "application/json" },
      body: "{}",
    });
    expect(replayRes.status).toBe(404);

    const captureRes = await fetch(`${server.origin}/ingest/capture/`, {
      method: "POST",
      headers: { origin: server.origin, "content-type": "application/json" },
      body: JSON.stringify({
        event: "cta_clicked",
        distinct_id: "d1",
        properties: { locale: "en" },
      }),
    });
    // Server has no POSTHOG_KEY configured in test env -> returns 204 cleanly (never 405!)
    expect(captureRes.status).toBe(204);
  }, 30_000);
});
