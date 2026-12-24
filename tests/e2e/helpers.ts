import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "../../apps/web/node_modules/playwright-core";

const webRequire = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { chromium } = webRequire(
  "playwright-core",
) as typeof import("../../apps/web/node_modules/playwright-core");

export interface CspEntry {
  readonly violatedDirective: string;
  readonly blockedURI: string;
}

/**
 * Launches bundled Playwright Chromium in CI (where `--with-deps chromium` installs it),
 * falling back to system Chrome (`channel: "chrome"`) on local workstations.
 */
export async function launchE2eBrowser(): Promise<Browser> {
  const bundledPath = chromium.executablePath();
  if (process.env.CI || existsSync(bundledPath)) {
    return chromium.launch({ headless: true });
  }
  return chromium.launch({ channel: "chrome", headless: true });
}

export async function attachTelemetry(page: Page): Promise<{ readonly errors: string[] }> {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });
  await page.addInitScript(() => {
    (window as unknown as { __cspViolations: CspEntry[] }).__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { __cspViolations: CspEntry[] }).__cspViolations.push({
        violatedDirective: event.violatedDirective,
        blockedURI: event.blockedURI,
      });
    });
  });
  return { errors };
}

export async function readCspViolations(page: Page): Promise<CspEntry[]> {
  return page.evaluate(
    () => (window as unknown as { __cspViolations?: CspEntry[] }).__cspViolations ?? [],
  );
}
