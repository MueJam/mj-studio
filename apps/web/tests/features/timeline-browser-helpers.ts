import type { Browser, Locator, Page } from "playwright-core";

interface CspViolation {
  readonly violatedDirective: string;
  readonly blockedURI: string;
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
  }
}

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });
  return errors;
}

export interface OpenedTimelineStudio {
  readonly page: Page;
  readonly errors: string[];
  readonly canvas: Locator;
  readonly mirror: Locator;
  readonly panel: Locator;
}

/** Opens `/studio/workspace`, taps CSP violations/console errors, waits for the wasm timeline. */
export async function openTimelineStudio(
  browser: Browser,
  origin: string,
): Promise<OpenedTimelineStudio> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations?.push({
        violatedDirective: event.violatedDirective,
        blockedURI: event.blockedURI,
      });
    });
  });
  await page.goto(`${origin}/studio/workspace`, { waitUntil: "load" });
  const panel = page.getByTestId("timeline-panel");
  await panel.waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="timeline-panel"]')?.getAttribute("data-kernel-kind") ===
      "wasm",
    undefined,
    { timeout: 20_000 },
  );
  const canvas = page.getByTestId("timeline-canvas");
  const mirror = page.getByTestId("timeline-mirror");
  await mirror.waitFor();
  await waitClipCount(page, 5);
  return { page, errors, canvas, mirror, panel };
}

export async function waitClipText(page: Page, clipId: string, expected: string): Promise<void> {
  await page.waitForFunction(
    ([id, text]) =>
      (
        document.querySelector(`[data-testid="timeline-mirror"] [data-clip-id="${id}"]`)
          ?.textContent ?? ""
      ).includes(text ?? ""),
    [clipId, expected],
    { timeout: 15_000 },
  );
}

export async function waitClipCount(page: Page, count: number): Promise<void> {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('[data-testid="timeline-mirror"]')?.getAttribute("data-clip-count") ===
      String(expected),
    count,
    { timeout: 15_000 },
  );
}

export async function openTimelineMenu(page: Page): Promise<void> {
  await page.getByTestId("timeline-more").click();
  await page.getByTestId("timeline-more-menu").waitFor();
}

export async function selectMirrorClip(page: Page, clipId: string): Promise<void> {
  await page.evaluate((id) => {
    const button = document.querySelector<HTMLButtonElement>(
      `[data-testid="timeline-mirror"] [data-clip-id="${id}"]`,
    );
    button?.click();
  }, clipId);
  await page.waitForFunction(
    (id) =>
      document
        .querySelector('[data-testid="timeline-mirror"]')
        ?.getAttribute("data-selected-clip-id") === id,
    clipId,
    { timeout: 10_000 },
  );
}
