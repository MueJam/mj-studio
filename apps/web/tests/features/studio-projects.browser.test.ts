import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPreviewServer, type TestPreviewServer } from "../routes/preview-server";

interface CspViolation {
  readonly violatedDirective: string;
  readonly blockedURI: string;
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
  }
}

const VIDEO_PATH = resolve(import.meta.dirname, "../../public/assets/video/bloom.webm");

let server: TestPreviewServer;
let browser: Browser;

async function waitWorkspaceAttr(page: Page, attr: string, expected: string, timeout = 30_000) {
  await page.waitForFunction(
    ([name, value]) =>
      document.querySelector('[data-testid="studio-workspace"]')?.getAttribute(name ?? "") ===
      value,
    [attr, expected],
    { timeout },
  );
}

beforeAll(async () => {
  server = await startTestPreviewServer();
  browser = await chromium.launch({ channel: "chrome", headless: true });
}, 90_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe("T-037 projects, OPFS persistence and real media import", () => {
  it("imports a real WebM through the lazy worker, persists to OPFS, and restores after reload", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        window.__cspViolations?.push({
          violatedDirective: event.violatedDirective,
          blockedURI: event.blockedURI,
        });
      });
    });

    await page.goto(`${server.origin}/studio/workspace`, { waitUntil: "load" });
    const workspace = page.getByTestId("studio-workspace");
    await workspace.waitFor();
    const initialClips = Number(await workspace.getAttribute("data-clip-count"));
    expect(Number(await workspace.getAttribute("data-media-count"))).toBe(3);
    expect(initialClips).toBeGreaterThan(0);

    await page.getByTestId("media-import-input").setInputFiles(VIDEO_PATH);
    await waitWorkspaceAttr(page, "data-media-count", "4", 60_000);
    await waitWorkspaceAttr(page, "data-save-state", "saved");
    expect(await page.locator(".studio-media-item__title", { hasText: "bloom" }).count()).toBe(1);
    const clipsAfterImport = Number(await workspace.getAttribute("data-clip-count"));
    expect(clipsAfterImport).toBe(initialClips + 1);
    expect(
      await page.locator("[data-media-id] .studio-media-item__meta").first().textContent(),
    ).toContain("video");
    await page.waitForFunction(
      () =>
        (document.querySelector<HTMLImageElement>(".studio-media-item__thumb")?.naturalWidth ?? 0) >
        0,
    );
    await page.getByLabel("Filter media").fill("bloom");
    expect(await page.locator(".studio-media-item").count()).toBe(1);
    await page.getByLabel("Sort media").selectOption("name");
    await page.getByLabel("Filter media").fill("");
    expect(await page.locator(".studio-media-item").count()).toBe(4);

    const dropResult = await page.evaluate(() => {
      const item = document.querySelector<HTMLElement>(".studio-media-item[data-media-id]");
      const timeline = document.querySelector<HTMLElement>('[data-testid="timeline-panel"]');
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="timeline-canvas"]');
      if (!item || !timeline || !canvas) return null;
      const itemId = item.dataset.mediaId ?? "";
      const rect = canvas.getBoundingClientRect();
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("application/x-muejam-media", itemId);
      dataTransfer.setData("text/plain", itemId);
      timeline.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: rect.left + 220,
          clientY: rect.top + 80,
        }),
      );
      const drop = new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer,
        clientX: rect.left + 220,
        clientY: rect.top + 80,
      });
      timeline.dispatchEvent(drop);
      return { itemId, prevented: drop.defaultPrevented };
    });
    expect(dropResult?.itemId.length ?? 0).toBeGreaterThan(0);
    expect(dropResult?.prevented).toBe(true);
    await waitWorkspaceAttr(page, "data-clip-count", String(clipsAfterImport + 1));
    await waitWorkspaceAttr(page, "data-save-state", "saved");

    const clipsAfterDrop = clipsAfterImport + 1;
    await page.reload({ waitUntil: "load" });
    await waitWorkspaceAttr(page, "data-media-count", "4");
    await waitWorkspaceAttr(page, "data-clip-count", String(clipsAfterDrop));
    await waitWorkspaceAttr(page, "data-save-state", "saved");
    expect(await page.locator(".studio-media-item__title", { hasText: "bloom" }).count()).toBe(1);
    await page.waitForFunction(
      () =>
        (document.querySelector<HTMLImageElement>(".studio-media-item__thumb")?.naturalWidth ?? 0) >
        0,
    );

    await page.getByTestId("project-menu-trigger").click();
    await page.getByTestId("project-new").click();
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLInputElement>('[data-testid="project-title-input"]')?.value ===
        "Untitled project",
    );
    await page.getByTestId("project-title-input").fill("Client cut");
    await page.getByTestId("project-title-input").press("Enter");
    await waitWorkspaceAttr(page, "data-save-state", "saved");
    expect(await page.locator(".studio__h1").textContent()).toBe("Client cut");
    expect(Number(await workspace.getAttribute("data-media-count"))).toBe(0);

    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(
      () => document.querySelector(".studio__h1")?.textContent === "Client cut",
    );
    await waitWorkspaceAttr(page, "data-media-count", "0");
    await page.getByTestId("project-menu-trigger").click();
    await page.getByTestId("project-delete").click();
    await page.getByTestId("project-delete").click();
    await waitWorkspaceAttr(page, "data-media-count", "4");
    expect(await page.getByTestId("project-switcher").locator("option").count()).toBe(1);
    expect(await page.locator(".studio-media-item__title", { hasText: "bloom" }).count()).toBe(1);

    expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  }, 120_000);
});
