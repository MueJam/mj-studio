import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Locator, Page } from "playwright-core";
import { expect } from "vitest";
import { HARNESS_LABELS } from "./design-system-harness-labels";

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

export interface AxeViolation {
  readonly id: string;
  readonly impact: string | null;
  readonly nodes: number;
}

export async function axeViolations(page: Page): Promise<readonly AxeViolation[]> {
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

export async function contrastFailures(
  page: Page,
): Promise<Array<{ text: string; ratio: number }>> {
  const pairs = [...(await textContrastPairs(page)), ...(await placeholderContrastPairs(page))];
  return pairs
    .map((pair) => ({ text: pair.text, ratio: contrastRatio(pair.color, pair.background) }))
    .filter((pair) => pair.ratio < 4.5);
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function expectBoxWithinViewport(
  box: Box | null,
  width: number,
  height: number,
  label: string,
): void {
  expect(box, label).not.toBeNull();
  expect(box?.x ?? -1, `${label} left`).toBeGreaterThanOrEqual(-0.5);
  expect((box?.x ?? 0) + (box?.width ?? 0), `${label} right`).toBeLessThanOrEqual(width + 0.5);
  expect(box?.y ?? -1, `${label} top`).toBeGreaterThanOrEqual(-0.5);
  expect((box?.y ?? 0) + (box?.height ?? 0), `${label} bottom`).toBeLessThanOrEqual(height + 0.5);
}

async function settleAnimations(locator: Locator): Promise<void> {
  await locator.evaluate(async (node) => {
    await Promise.all(
      node.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

async function expectNoOverflow(page: Page, width: number, label: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 0.5,
  );
  expect(overflow, label).toBe(false);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    `${label} scrollWidth`,
  ).toBeLessThanOrEqual(width + 0.5);
}

export async function assertOverlaysFitViewport(
  page: Page,
  locale: "en" | "ar",
  label: string,
  width: number,
  height: number,
): Promise<void> {
  const labels = HARNESS_LABELS[locale];
  await page.getByRole("button", { name: labels.openMenu }).click();
  const menu = page.getByRole("menu", { name: labels.menuLabel });
  expect(await menu.isVisible(), `${label} menu visible`).toBe(true);
  await settleAnimations(menu);
  expectBoxWithinViewport(await menu.boundingBox(), width, height, `${label} menu`);
  await expectNoOverflow(page, width, `${label} menu`);
  await page.keyboard.press("Escape");
  expect(await menu.count(), `${label} menu closed`).toBe(0);

  await page.getByRole("button", { name: labels.tooltipTarget }).focus();
  const tooltip = page.getByRole("tooltip");
  expect(await tooltip.isVisible(), `${label} tooltip visible`).toBe(true);
  expect(await tooltip.textContent(), `${label} tooltip copy`).toBe(labels.tooltipDetail);
  await settleAnimations(tooltip);
  expectBoxWithinViewport(await tooltip.boundingBox(), width, height, `${label} tooltip`);
  await expectNoOverflow(page, width, `${label} tooltip`);
  await page.keyboard.press("Escape");
  expect(await tooltip.count(), `${label} tooltip closed`).toBe(0);

  const openDialog = page.getByRole("button", { name: labels.openDialog });
  await openDialog.click();
  const openModal = page.locator("dialog[open]");
  expect(await openModal.isVisible(), `${label} dialog visible`).toBe(true);
  await settleAnimations(openModal);
  expectBoxWithinViewport(await openModal.boundingBox(), width, height, `${label} dialog`);
  await expectNoOverflow(page, width, `${label} dialog`);
  await page.keyboard.press("Escape");
  expect(await page.locator("dialog[open]").count(), `${label} dialog closed`).toBe(0);

  await page.getByRole("button", { name: labels.openSheet }).click();
  expect(await openModal.isVisible(), `${label} sheet visible`).toBe(true);
  await settleAnimations(openModal);
  expectBoxWithinViewport(await openModal.boundingBox(), width, height, `${label} sheet`);
  await expectNoOverflow(page, width, `${label} sheet`);
  await page.keyboard.press("Escape");
  expect(await page.locator("dialog[open]").count(), `${label} sheet closed`).toBe(0);

  await page.getByRole("button", { name: labels.bottomSheet }).click();
  expect(await openModal.isVisible(), `${label} bottom sheet visible`).toBe(true);
  await settleAnimations(openModal);
  expectBoxWithinViewport(await openModal.boundingBox(), width, height, `${label} bottom sheet`);
  await expectNoOverflow(page, width, `${label} bottom sheet`);
  await page.keyboard.press("Escape");
  expect(await page.locator("dialog[open]").count(), `${label} bottom sheet closed`).toBe(0);

  await page.getByRole("button", { name: labels.showToast }).click();
  const toast = page.locator(".mj-toast");
  expect(await toast.isVisible(), `${label} toast visible`).toBe(true);
  await settleAnimations(toast);
  expectBoxWithinViewport(await toast.boundingBox(), width, height, `${label} toast`);
  await expectNoOverflow(page, width, `${label} toast`);
  await page.getByRole("button", { name: labels.dismissToast }).click();
  expect(await toast.count(), `${label} toast closed`).toBe(0);
}
