import type { Page } from "playwright-core";
import { expect } from "vitest";
import { axeViolations } from "./design-system-browser-helpers";
import { HARNESS_LABELS } from "./design-system-harness-labels";

const FORBIDDEN_ENGLISH_DEFAULTS =
  /Dismiss notification|Media unavailable|No media selected|Dialog body content|Overview panel content|Open menu|Tooltip target|Show toast|Close/;

export async function assertNoUntranslatedEnglishDefaults(page: Page): Promise<void> {
  const labels = HARNESS_LABELS.ar;
  const text = (await page.locator("body").textContent()) ?? "";
  expect(text).not.toMatch(FORBIDDEN_ENGLISH_DEFAULTS);
  expect(text).toContain(labels.mediaErrorFallback);
  expect(text).toContain(labels.mediaEmptyFallback);
  expect(text).toContain(labels.tabOverview);
}

export async function exerciseArabicOverlayParity(page: Page): Promise<void> {
  const labels = HARNESS_LABELS.ar;
  await assertNoUntranslatedEnglishDefaults(page);

  const openMenu = page.getByRole("button", { name: labels.openMenu });
  await openMenu.click();
  expect(await page.getByRole("menu", { name: labels.menuLabel }).isVisible()).toBe(true);
  await page.keyboard.press("Escape");
  expect(await page.getByRole("menu").count()).toBe(0);
  expect(await openMenu.evaluate((node) => node === document.activeElement)).toBe(true);

  const tooltipTarget = page.getByRole("button", { name: labels.tooltipTarget });
  await tooltipTarget.focus();
  expect(await page.getByRole("tooltip").textContent()).toBe(labels.tooltipDetail);
  await page.keyboard.press("Escape");
  expect(await page.getByRole("tooltip").count()).toBe(0);

  const openDialog = page.getByRole("button", { name: labels.openDialog });
  await openDialog.click();
  expect(await page.getByText(labels.dialogBody).isVisible()).toBe(true);
  expect(await page.getByRole("button", { name: labels.closeDialog }).isVisible()).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  expect(await page.locator("dialog[open]").count()).toBe(0);
  expect(await openDialog.evaluate((node) => node === document.activeElement)).toBe(true);

  const openSheet = page.getByRole("button", { name: labels.openSheet });
  await openSheet.click();
  expect(await page.getByText(labels.sheetBody).isVisible()).toBe(true);
  await page.keyboard.press("Escape");
  expect(await page.locator("dialog[open]").count()).toBe(0);

  const showToast = page.getByRole("button", { name: labels.showToast });
  await showToast.click();
  expect(await page.getByText(labels.saved, { exact: true }).isVisible()).toBe(true);
  await page.getByRole("button", { name: labels.dismissToast }).click();
  expect(await page.getByText(labels.saved, { exact: true }).count()).toBe(0);
  expect(await showToast.evaluate((node) => node === document.activeElement)).toBe(true);
}
