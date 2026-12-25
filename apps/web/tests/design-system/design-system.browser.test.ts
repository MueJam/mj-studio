import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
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

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

interface AxeViolation {
  readonly id: string;
  readonly impact: string | null;
  readonly nodes: number;
}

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

async function axeViolations(page: Page): Promise<readonly AxeViolation[]> {
  await page.evaluate(axeSource);
  return await page.evaluate(async () => {
    const scope = window as Window & {
      axe?: {
        run: (
          context: Document,
          options: unknown,
        ) => Promise<{
          violations: Array<{ id: string; impact: string | null; nodes: unknown[] }>;
        }>;
      };
    };
    if (!scope.axe) throw new Error("axe-core did not attach to window");
    const result = await scope.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.length,
    }));
  });
}

function parseColor(value: string): [number, number, number] {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
}

function luminance(rgb: [number, number, number]): number {
  const channels = rgb.map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function contrastRatio(foreground: string, background: string): number {
  const a = luminance(parseColor(foreground));
  const b = luminance(parseColor(background));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

interface ColorPair {
  readonly text: string;
  readonly color: string;
  readonly background: string;
}

async function textContrastPairs(page: Page): Promise<ColorPair[]> {
  return await page.evaluate(() => {
    const output: Array<{ text: string; color: string; background: string }> = [];
    const nodes = document.querySelectorAll<HTMLElement>(
      'button, input, select, [role="status"], [role="alert"], [class*="bg-paper"], [class*="bg-iris"], [class*="bg-status-"], [data-surface="studio"]',
    );
    for (const element of nodes) {
      const style = getComputedStyle(element);
      const background = style.backgroundColor;
      const text = (element.textContent ?? "").trim().slice(0, 40);
      const transparent = background === "rgba(0, 0, 0, 0)" || background === "transparent";
      if (transparent || text.length === 0 || element.matches("input, select, textarea")) continue;
      output.push({ text: `${element.tagName}:${text}`, color: style.color, background });
    }
    return output;
  });
}

async function placeholderContrastPairs(page: Page): Promise<ColorPair[]> {
  return await page.evaluate(() => {
    return [...document.querySelectorAll<HTMLElement>("input[placeholder]")].flatMap((element) => {
      const style = getComputedStyle(element);
      const placeholder = getComputedStyle(element, "::placeholder").color;
      const background = style.backgroundColor;
      if (placeholder === "rgba(0, 0, 0, 0)" || background === "rgba(0, 0, 0, 0)") return [];
      return [{ text: `${element.tagName}:placeholder`, color: placeholder, background }];
    });
  });
}

async function contrastFailures(page: Page): Promise<Array<{ text: string; ratio: number }>> {
  const pairs = [...(await textContrastPairs(page)), ...(await placeholderContrastPairs(page))];
  return pairs
    .map((pair) => ({ text: pair.text, ratio: contrastRatio(pair.color, pair.background) }))
    .filter((pair) => pair.ratio < 4.5);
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
      const fontInfo = await page.evaluate(() => {
        const family = getComputedStyle(document.body).fontFamily;
        const first = family.split(",")[0]?.trim().replace(/["']/g, "") ?? "";
        return {
          family,
          loaded: document.fonts.check(`16px "${first}"`),
          latinLoaded: document.fonts.check("16px alexandriaLatin", "Cairo"),
          arabicLoaded: document.fonts.check("16px alexandriaArabic", "نظام"),
          fontFaces: document.fonts.size,
          status: document.fonts.status,
        };
      });
      expect(fontInfo.family).not.toMatch(/^system-ui/);
      expect(fontInfo.loaded).toBe(true);
      expect(fontInfo.latinLoaded).toBe(true);
      expect(fontInfo.arabicLoaded).toBe(true);
      expect(fontInfo.fontFaces).toBeGreaterThan(0);
      expect(fontInfo.status).toBe("loaded");
      const woff2Requests = requests.filter((url) => url.endsWith(".woff2"));
      expect(woff2Requests.length).toBeGreaterThan(0);
      expect(woff2Requests.every((url) => url.startsWith(harnessServer.origin))).toBe(true);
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
      const addItemBox = await page.getByRole("button", { name: "Add item" }).boundingBox();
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
    const overview = page.getByRole("tab", { name: "Overview" });
    await overview.focus();
    await page.keyboard.press("ArrowRight");
    expect(await page.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe(
      "true",
    );

    const menuTrigger = page.getByRole("button", { name: "Open menu" });
    await menuTrigger.click();
    expect(await page.getByRole("menu").isVisible()).toBe(true);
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
    expect(await page.getByRole("menu").isVisible()).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe("Delete");
    await page.keyboard.press("Escape");
    expect(await page.getByRole("menu").count()).toBe(0);

    const tooltipTarget = page.getByRole("button", { name: "Tooltip target" });
    await tooltipTarget.focus();
    expect(await page.getByRole("tooltip").isVisible()).toBe(true);
    const tooltipDescription = await tooltipTarget.getAttribute("aria-describedby");
    expect(tooltipDescription).toBeTruthy();
    expect(
      await page.evaluate((id) => {
        const node = document.getElementById(id ?? "");
        return node?.getAttribute("role") === "tooltip" ? node.textContent : null;
      }, tooltipDescription),
    ).toBe("Tooltip detail");
    await page.keyboard.press("Escape");
    expect(await page.getByRole("tooltip").count()).toBe(0);
    expect(await tooltipTarget.getAttribute("aria-describedby")).toBeNull();
    await page.getByRole("button", { name: "Show toast" }).focus();
    await tooltipTarget.hover();
    await page.waitForTimeout(300);
    expect(await page.getByRole("tooltip").isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.getByRole("tooltip").count()).toBe(0);

    await page.getByRole("button", { name: "Show toast" }).click();
    expect(await page.getByText("Saved", { exact: true }).isVisible()).toBe(true);
    await page.getByRole("button", { name: "Dismiss notification" }).click();
    expect(await page.getByText("Saved", { exact: true }).count()).toBe(0);

    await page.getByRole("button", { name: "Open dialog" }).click();
    const dialog = page.locator("dialog[open]");
    expect(await dialog.isVisible()).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    expect(await page.locator("dialog[open]").count()).toBe(0);

    await page.getByRole("button", { name: "Open sheet" }).click();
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
    const arabicOverview = rtl.page.getByRole("tab", { name: "Overview" });
    await arabicOverview.focus();
    await rtl.page.keyboard.press("ArrowLeft");
    expect(await rtl.page.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    await rtl.page.getByRole("button", { name: "Open sheet" }).click();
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
    await reduced.page.getByRole("button", { name: "Open dialog" }).click();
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
