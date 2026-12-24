import type { Page } from "playwright-core";

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });
  return errors;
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
