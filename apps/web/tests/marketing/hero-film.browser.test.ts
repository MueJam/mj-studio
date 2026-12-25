import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FILM_CHAPTERS,
  FILM_FIRST_FRAME_BUDGET_BYTES,
  firstFrameBudgetBytes,
} from "../../src/modules/marketing/film";
import { axeViolations } from "../design-system/design-system-browser-helpers";
import {
  installViolationCollector,
  launchBrowser,
  type RunningServer,
  readViolations,
  startNextProduction,
} from "../routes/next-foundation-helpers";

let server: RunningServer;
let browser: Browser;

async function stubAnonSession(page: Page): Promise<void> {
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "content-type": "application/json" },
      body: "null",
    });
  });
}

describe("T-059 web-native 24s hero film (Playwright)", () => {
  beforeAll(async () => {
    server = await startNextProduction();
    browser = await launchBrowser();
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("enforces first-frame <= 300 KiB, lazy frames 2-4, zero inline styles, Live chapters & EN/AR a11y", async () => {
    expect(firstFrameBudgetBytes()).toBeLessThanOrEqual(FILM_FIRST_FRAME_BUDGET_BYTES);
    expect(FILM_CHAPTERS.map((c) => c.id)).toEqual(["local", "edit", "recipes", "preview"]);

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const artRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (url.includes("/art/")) artRequests.push(url);
    });
    await stubAnonSession(page);
    await installViolationCollector(page);
    try {
      await page.goto(`${server.origin}/en`, { waitUntil: "load" });
      const film = page.getByTestId("hero-film-player");
      await film.waitFor({ state: "visible" });
      expect(await readViolations(page)).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);
      expect(await page.locator('[data-testid="hero-film-player"] [style]').count()).toBe(0);

      // Film mounts only frame 1 initially (no hidden preloaded img nodes for frames 2-4);
      // note Home page sections below the fold (`ProofBand` + `RecipesGrid`) reuse those plates.
      const initialFilmSrc = await page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll('[data-testid="hero-film-player"] img'));
        return imgs.map((img) => (img instanceof HTMLImageElement ? img.currentSrc : ""));
      });
      expect(initialFilmSrc).toHaveLength(1);
      expect(initialFilmSrc[0]).toContain("plate-tiger");
      expect(artRequests.some((u) => u.includes("plate-tiger"))).toBe(true);

      // First-frame actual fetched size stays <= 300 KiB
      const firstFrameBytes = await page.evaluate(() => {
        const img = document.querySelector('[data-testid="hero-film-player"] img');
        if (!(img instanceof HTMLImageElement) || !img.currentSrc) return 0;
        const entry = performance.getEntriesByName(img.currentSrc)[0];
        return entry instanceof PerformanceResourceTiming ? entry.encodedBodySize : 0;
      });
      expect(firstFrameBytes).toBeLessThanOrEqual(FILM_FIRST_FRAME_BUDGET_BYTES);

      // Autoplays on load; caption live region stays off during passive playback
      const toggle = page.getByTestId("hero-film-toggle");
      const caption = page.getByTestId("hero-film-caption");
      expect(await film.getAttribute("data-playing")).toBe("true");
      expect(await toggle.getAttribute("aria-pressed")).toBeNull();
      expect(await toggle.getAttribute("aria-label")).toBe("Pause film");
      expect(await caption.getAttribute("aria-live")).toBe("off");
      await page.getByTestId("hero-film-overlay-local").waitFor({ state: "visible" });

      // Keyboard activation on Pause toggle (Enter) and chapter button (Space)
      await toggle.focus();
      await page.keyboard.press("Enter");
      expect(await film.getAttribute("data-playing")).toBe("false");
      expect(await toggle.getAttribute("aria-label")).toBe("Play film");
      expect(await caption.getAttribute("aria-live")).toBe("polite");

      const editBtn = page.getByTestId("hero-film-chapter-edit");
      await editBtn.focus();
      await page.keyboard.press("Space");
      expect(await film.getAttribute("data-chapter")).toBe("edit");
      expect(await page.getByTestId("hero-film-badge").textContent()).toContain("Live");
      await page.getByTestId("hero-film-overlay-edit").waitFor({ state: "visible" });

      await page.getByTestId("hero-film-chapter-recipes").click();
      expect(await film.getAttribute("data-chapter")).toBe("recipes");
      expect(await page.getByTestId("hero-film-badge").textContent()).toContain("Live");
      await page.getByTestId("hero-film-overlay-recipes").waitFor({ state: "visible" });

      await page.getByTestId("hero-film-chapter-preview").click();
      expect(await film.getAttribute("data-chapter")).toBe("preview");
      expect(await page.getByTestId("hero-film-badge").textContent()).toContain("Aspect preview");
      await page.getByTestId("hero-film-overlay-preview").waitFor({ state: "visible" });
      expect(
        await page
          .locator('[data-testid="hero-film-player"] img')
          .evaluate((el) => (el instanceof HTMLImageElement ? el.getAttribute("src") : "")),
      ).toContain("plate-dancer");
      expect(await page.getByTestId("hero-film-cta").getAttribute("href")).toBe("/en/studio");

      // Arabic RTL caption, axe AA, zero letter-spacing on labels & zero overflow on 360px
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`${server.origin}/ar`, { waitUntil: "load" });
      await page.getByTestId("hero-film-player").waitFor({ state: "visible" });
      expect(await axeViolations(page)).toEqual([]);
      await page.getByTestId("hero-film-chapter-preview").click();
      expect(await page.getByTestId("hero-film-badge").textContent()).toContain("معاينة الأبعاد");
      expect(await page.getByTestId("hero-film-caption").textContent()).toContain("16:9");
      const rtlMetrics = await page.evaluate(() => {
        const badge = document.querySelector('[data-testid="hero-film-badge"]');
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          letterSpacing: badge ? getComputedStyle(badge).letterSpacing : "",
        };
      });
      expect(rtlMetrics.overflow).toBe(false);
      expect(["0px", "normal"]).toContain(rtlMetrics.letterSpacing);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it("auto-pauses/resumes on scroll and locks autoplay under prefers-reduced-motion", async () => {
    const reducedCtx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    const reducedPage = await reducedCtx.newPage();
    await stubAnonSession(reducedPage);
    try {
      await reducedPage.goto(`${server.origin}/en`, { waitUntil: "load" });
      const film = reducedPage.getByTestId("hero-film-player");
      const toggle = reducedPage.getByTestId("hero-film-toggle");
      await film.waitFor({ state: "visible" });
      expect(await film.getAttribute("data-reduced-motion")).toBe("true");
      expect(await film.getAttribute("data-playing")).toBe("false");
      expect(await toggle.isDisabled()).toBe(true);
      expect(await toggle.getAttribute("aria-describedby")).toBe("hero-film-reduced-note");
      await reducedPage.getByTestId("hero-film-reduced-note").waitFor({ state: "visible" });

      // Manual chapter navigation stays interactive under reduced motion
      await reducedPage.getByTestId("hero-film-chapter-recipes").click();
      expect(await film.getAttribute("data-chapter")).toBe("recipes");
    } finally {
      await reducedCtx.close();
    }

    const scrollCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const scrollPage = await scrollCtx.newPage();
    await stubAnonSession(scrollPage);
    try {
      await scrollPage.goto(`${server.origin}/en`, { waitUntil: "load" });
      const film = scrollPage.getByTestId("hero-film-player");
      const toggle = scrollPage.getByTestId("hero-film-toggle");
      await film.waitFor({ state: "visible" });
      expect(await film.getAttribute("data-playing")).toBe("true");
      expect(await toggle.getAttribute("aria-label")).toBe("Pause film");

      await scrollPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await scrollPage.waitForTimeout(250);
      expect(await film.getAttribute("data-playing")).toBe("false");
      expect(await toggle.getAttribute("aria-label")).toBe("Play film");

      await scrollPage.evaluate(() => window.scrollTo(0, 0));
      await scrollPage.waitForTimeout(250);
      expect(await film.getAttribute("data-playing")).toBe("true");
      expect(await toggle.getAttribute("aria-label")).toBe("Pause film");
    } finally {
      await scrollCtx.close();
    }
  }, 60_000);
});
