import type { Browser, BrowserContext, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ensureWorkerBuild,
  installViolationCollector,
  launchBrowser,
  type RunningServer,
  readViolations,
  startNextProduction,
  trackPage,
} from "../routes/next-foundation-helpers";
import {
  assertOverlaysFitViewport,
  axeViolations,
  contrastFailures,
} from "./design-system-browser-helpers";
import { HARNESS_LABELS } from "./design-system-harness-labels";
import { exerciseArabicOverlayParity } from "./design-system-localization";

let gatedServer: RunningServer;
let harnessServer: RunningServer;
let browser: Browser;

async function openHarness(
  locale: "en" | "ar",
  options: {
    viewport?: { width: number; height: number };
    reducedMotion?: "reduce" | "no-preference";
  } = {},
): Promise<{
  context: BrowserContext;
  page: Page;
  errors: string[];
  requests: string[];
  responseStatus: number;
}> {
  const context = await browser.newContext({
    viewport: options.viewport ?? { width: 1280, height: 900 },
    reducedMotion: options.reducedMotion ?? "no-preference",
  });
  const page = await context.newPage();
  await installViolationCollector(page);
  const errors = trackPage(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const response = await page.goto(`${harnessServer.origin}/${locale}/harness/design-system`, {
    waitUntil: "load",
  });
  await page.evaluate(() => document.fonts.ready);
  return {
    context,
    page,
    errors: errors.errors,
    requests,
    responseStatus: response?.status() ?? 0,
  };
}

describe("T-057 design system browser, RTL, axe and CSP proof", () => {
  beforeAll(async () => {
    await ensureWorkerBuild();
    gatedServer = await startNextProduction({ MUEJAM_DESIGN_SYSTEM_HARNESS: "0" });
    harnessServer = await startNextProduction({ MUEJAM_DESIGN_SYSTEM_HARNESS: "1" });
    browser = await launchBrowser();
  }, 420_000);

  afterAll(async () => {
    await browser?.close();
    await harnessServer?.close();
    await gatedServer?.close();
  });

  it("gates the harness with 404 by default and emits strict nonce CSP/SSR markup", async () => {
    const gated = await fetch(`${gatedServer.origin}/en/harness/design-system`);
    expect(gated.status).toBe(404);
    const response = await fetch(`${harnessServer.origin}/en/harness/design-system`);
    expect(response.status).toBe(200);
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("'nonce-");
    const html = await response.text();
    expect(html).toContain('aria-describedby="harness-email-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="harness-name-description"');
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).not.toMatch(/<style\b/i);
  });

  it("passes axe, contrast, font loading, 44px targets and focus rings in EN and AR", async () => {
    for (const locale of ["en", "ar"] as const) {
      const { context, page, errors, requests, responseStatus } = await openHarness(locale);
      expect(responseStatus).toBe(200);
      expect(await page.locator("html").getAttribute("dir")).toBe(locale === "ar" ? "rtl" : "ltr");
      expect(await page.locator("html").getAttribute("lang")).toBe(locale);
      const fontInfo = await page.evaluate(async () => {
        const [arabicFaces, latinFaces, monoFaces] = await Promise.all([
          document.fonts.load('16px "alexandriaArabic"', "نظام"),
          document.fonts.load('16px "alexandriaLatin"', "Cairo"),
          document.fonts.load('16px "jetbrainsMono"', "Mono"),
        ]);
        await document.fonts.ready;
        const family = getComputedStyle(document.body).fontFamily;
        const first = family.split(",")[0]?.trim().replace(/["']/g, "") ?? "";
        return {
          family,
          loaded: document.fonts.check(`16px "${first}"`),
          latinLoaded: document.fonts.check("16px alexandriaLatin", "Cairo"),
          arabicLoaded: document.fonts.check("16px alexandriaArabic", "نظام"),
          monoLoaded: document.fonts.check("16px jetbrainsMono", "Mono"),
          arabicFaces: arabicFaces.length,
          latinFaces: latinFaces.length,
          monoFaces: monoFaces.length,
          fontFaces: document.fonts.size,
          status: document.fonts.status,
        };
      });
      expect(fontInfo.family).not.toMatch(/^system-ui/);
      expect(fontInfo.loaded).toBe(true);
      expect(fontInfo.latinLoaded).toBe(true);
      expect(fontInfo.arabicLoaded).toBe(true);
      expect(fontInfo.monoLoaded).toBe(true);
      expect(fontInfo.arabicFaces).toBeGreaterThan(0);
      expect(fontInfo.latinFaces).toBeGreaterThan(0);
      expect(fontInfo.monoFaces).toBeGreaterThan(0);
      expect(fontInfo.fontFaces).toBeGreaterThan(0);
      expect(fontInfo.status).toBe("loaded");
      const woff2Requests = requests.filter((url) => url.endsWith(".woff2"));
      expect(woff2Requests.length).toBeGreaterThan(0);
      expect(woff2Requests.every((url) => url.startsWith(harnessServer.origin))).toBe(true);
      expect(woff2Requests.some((url) => url.includes("alexandria_arabic"))).toBe(true);
      expect(woff2Requests.some((url) => url.includes("alexandria_latin"))).toBe(true);
      expect(woff2Requests.some((url) => url.includes("jetbrains_mono"))).toBe(true);
      expect(
        requests.some((url) =>
          /fonts\.googleapis|fonts\.gstatic|\/assets\/fonts\/instrument/i.test(url),
        ),
      ).toBe(false);

      expect(await axeViolations(page)).toEqual([]);
      expect(await contrastFailures(page)).toEqual([]);
      expect(await readViolations(page)).toEqual([]);

      const smallTargets = await page.evaluate(() => {
        const nodes = document.querySelectorAll<HTMLElement>(
          "button:not([hidden]), [role=tab], input:not([type=hidden]), select",
        );
        return [...nodes]
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
          })
          .map((node) => ({
            tag: node.tagName,
            label: (node.getAttribute("aria-label") ?? node.textContent ?? "").trim().slice(0, 24),
            height: node.getBoundingClientRect().height,
          }))
          .filter((item) => item.height < 43.5);
      });
      expect(smallTargets, locale).toEqual([]);
      const addItemBox = await page
        .getByRole("button", { name: HARNESS_LABELS[locale].addItem })
        .boundingBox();
      expect(addItemBox).not.toBeNull();
      expect(Math.round(addItemBox?.width ?? 0)).toBe(44);
      expect(Math.round(addItemBox?.height ?? 0)).toBe(44);

      await page.keyboard.press("Tab");
      const focusStyle = await page.evaluate(() => {
        const element = document.activeElement;
        if (!(element instanceof HTMLElement)) return null;
        const style = getComputedStyle(element);
        return { tag: element.tagName, width: style.outlineWidth, style: style.outlineStyle };
      });
      expect(focusStyle?.style).toBe("solid");
      expect(focusStyle?.width).toBe("2px");
      expect(await page.evaluate(() => document.querySelectorAll("[style]").length)).toBe(0);
      expect(await readViolations(page)).toEqual([]);
      expect(errors).toEqual([]);
      await context.close();
    }
  }, 60_000);

  it("handles keyboard overlays, RTL tab direction and zero inline styles after interactions", async () => {
    const { context, page, errors } = await openHarness("en");
    const labels = HARNESS_LABELS.en;
    const overview = page.getByRole("tab", { name: labels.tabOverview });
    await overview.focus();
    await page.keyboard.press("ArrowRight");
    expect(
      await page.getByRole("tab", { name: labels.tabDetails }).getAttribute("aria-selected"),
    ).toBe("true");

    const menuTrigger = page.getByRole("button", { name: labels.openMenu });
    await menuTrigger.click();
    expect(await page.getByRole("menu", { name: labels.menuLabel }).isVisible()).toBe(true);
    expect(
      await page.getByRole("menuitemcheckbox", { name: "Grid view" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(await page.getByRole("menuitem", { name: "Rename" }).count()).toBe(1);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    expect(await page.getByRole("menu").count()).toBe(0);
    expect(await menuTrigger.evaluate((el) => el === document.activeElement)).toBe(true);
    await menuTrigger.focus();
    await page.keyboard.press("ArrowUp");
    expect(await page.getByRole("menu", { name: labels.menuLabel }).isVisible()).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe("Delete");
    await page.keyboard.press("Escape");
    expect(await page.getByRole("menu").count()).toBe(0);

    const tooltipTarget = page.getByRole("button", { name: labels.tooltipTarget });
    await tooltipTarget.focus();
    expect(await page.getByRole("tooltip").isVisible()).toBe(true);
    const tooltipDescription = await tooltipTarget.getAttribute("aria-describedby");
    expect(tooltipDescription).toBeTruthy();
    expect(
      await page.evaluate((id) => {
        const node = document.getElementById(id ?? "");
        return node?.getAttribute("role") === "tooltip" ? node.textContent : null;
      }, tooltipDescription),
    ).toBe(labels.tooltipDetail);
    await page.keyboard.press("Escape");
    expect(await page.getByRole("tooltip").count()).toBe(0);
    expect(await tooltipTarget.getAttribute("aria-describedby")).toBeNull();
    const showToast = page.getByRole("button", { name: labels.showToast });
    await showToast.focus();
    await tooltipTarget.hover();
    await page.waitForTimeout(300);
    expect(await page.getByRole("tooltip").isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.getByRole("tooltip").count()).toBe(0);

    await showToast.click();
    expect(await page.getByText(labels.saved, { exact: true }).isVisible()).toBe(true);
    await page.getByRole("button", { name: labels.dismissToast }).click();
    expect(await page.getByText(labels.saved, { exact: true }).count()).toBe(0);
    expect(await showToast.evaluate((el) => el === document.activeElement)).toBe(true);

    const openDialog = page.getByRole("button", { name: labels.openDialog });
    await openDialog.click();
    const dialog = page.locator("dialog[open]");
    expect(await dialog.isVisible()).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    expect(await page.locator("dialog[open]").count()).toBe(0);
    expect(await openDialog.evaluate((el) => el === document.activeElement)).toBe(true);

    await page.setViewportSize({ width: 1280, height: 500 });
    await page.evaluate(() => window.scrollTo(0, 250));
    const lockedScroll = await page.evaluate(() => window.scrollY);
    expect(lockedScroll).toBeGreaterThan(0);
    await openDialog.evaluate((node) => (node as HTMLButtonElement).click());
    expect(await page.locator("dialog[open]").isVisible()).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.classList.contains("mj-scroll-locked")),
    ).toBe(true);
    await page.mouse.move(640, 250);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.scrollY)).toBe(lockedScroll);
    await page.keyboard.press("Escape");
    expect(await page.locator("dialog[open]").count()).toBe(0);
    expect(
      await page.evaluate(() => document.documentElement.classList.contains("mj-scroll-locked")),
    ).toBe(false);
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.getByRole("button", { name: labels.openSheet }).click();
    const ltrSheet = await page.locator("dialog[open]").boundingBox();
    expect(ltrSheet).not.toBeNull();
    expect((ltrSheet?.x ?? 0) + (ltrSheet?.width ?? 0)).toBeGreaterThan(640);
    expect(
      await page
        .locator("dialog[open]")
        .evaluate((node) => getComputedStyle(node).getPropertyValue("--mj-sheet-enter-x").trim()),
    ).toBe("1.25rem");
    await page.keyboard.press("Escape");
    expect(await page.locator("dialog[open]").count()).toBe(0);
    await page.getByRole("button", { name: "Bottom sheet" }).click();
    expect(
      await page
        .locator("dialog[open]")
        .evaluate((node) => getComputedStyle(node).getPropertyValue("--mj-sheet-enter-y").trim()),
    ).toBe("1.25rem");
    await page.keyboard.press("Escape");
    expect(await page.locator("dialog[open]").count()).toBe(0);

    const firstAccordion = page.getByRole("button", { name: "First section" });
    const secondAccordion = page.getByRole("button", { name: "Second section" });
    expect(await page.getByRole("button", { name: "Disabled section" }).isDisabled()).toBe(true);
    await secondAccordion.focus();
    await page.keyboard.press("ArrowDown");
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(
      "First section",
    );
    await page.keyboard.press("End");
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(
      "Second section",
    );
    await firstAccordion.click();
    expect(await firstAccordion.getAttribute("aria-expanded")).toBe("true");
    expect(await page.getByText("First panel content.").isVisible()).toBe(true);
    await secondAccordion.click();
    expect(await firstAccordion.getAttribute("aria-expanded")).toBe("false");
    expect(await page.evaluate(() => document.querySelectorAll("[style]").length)).toBe(0);
    expect(await readViolations(page)).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();

    const rtl = await openHarness("ar");
    const arLabels = HARNESS_LABELS.ar;
    const arabicOverview = rtl.page.getByRole("tab", { name: arLabels.tabOverview });
    await arabicOverview.focus();
    await rtl.page.keyboard.press("ArrowLeft");
    expect(
      await rtl.page.getByRole("tab", { name: arLabels.tabDetails }).getAttribute("aria-selected"),
    ).toBe("true");
    await exerciseArabicOverlayParity(rtl.page);
    await rtl.page.getByRole("button", { name: arLabels.openSheet }).click();
    const rtlSheet = await rtl.page.locator("dialog[open]").boundingBox();
    expect(rtlSheet).not.toBeNull();
    expect(rtlSheet?.x ?? 0).toBeLessThan(320);
    expect(
      await rtl.page
        .locator("dialog[open]")
        .evaluate((node) => getComputedStyle(node).getPropertyValue("--mj-sheet-enter-x").trim()),
    ).toBe("-1.25rem");
    await rtl.page.keyboard.press("Escape");
    expect(await rtl.page.evaluate(() => document.querySelectorAll("[style]").length)).toBe(0);
    expect(await readViolations(rtl.page)).toEqual([]);
    expect(rtl.errors).toEqual([]);
    await rtl.context.close();
  }, 60_000);

  it("prevents overflow at 320-1440 widths and honors prefers-reduced-motion", async () => {
    for (const locale of ["en", "ar"] as const) {
      const { context, page } = await openHarness(locale);
      for (const width of [320, 375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 0.5,
        );
        expect(overflow, `${locale}@${width}`).toBe(false);

        await assertOverlaysFitViewport(page, locale, `${locale}@${width}`, width, 900);
      }
      await context.close();
    }
    const reduced = await openHarness("en", { reducedMotion: "reduce" });
    const durations = await reduced.page.evaluate(() => {
      const skeleton = document.querySelector<HTMLElement>(".mj-skeleton");
      const button = document.querySelector<HTMLElement>("button");
      return {
        skeletonAnimation: skeleton ? getComputedStyle(skeleton).animationDuration : "",
        buttonTransition: button ? getComputedStyle(button).transitionDuration : "",
      };
    });
    const parseDurationMs = (value: string): number =>
      value.endsWith("ms") ? Number.parseFloat(value) : Number.parseFloat(value) * 1000;
    expect(parseDurationMs(durations.skeletonAnimation)).toBeLessThanOrEqual(0.02);
    expect(parseDurationMs(durations.buttonTransition)).toBeLessThanOrEqual(0.02);
    await reduced.page.getByRole("button", { name: HARNESS_LABELS.en.openDialog }).click();
    expect(await reduced.page.locator("dialog[open]").isVisible()).toBe(true);
    const dialogAnimation = await reduced.page
      .locator("dialog[open]")
      .evaluate((node) => getComputedStyle(node).animationDuration);
    expect(parseDurationMs(dialogAnimation)).toBeLessThanOrEqual(0.02);
    await reduced.page.keyboard.press("Escape");
    expect(await reduced.page.evaluate(() => document.querySelectorAll("[style]").length)).toBe(0);
    expect(await readViolations(reduced.page)).toEqual([]);
    await reduced.context.close();
  }, 60_000);
});
