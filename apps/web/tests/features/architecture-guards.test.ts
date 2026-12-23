import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../..", import.meta.url));
const WEB_SRC = join(REPO_ROOT, "apps/web/src");
const UI_SRC = join(REPO_ROOT, "packages/ui/src");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe("T-030 architectural & strict CSP guards", () => {
  it("forbids @muejam/db, mediabunny, inline style={{, and tests inside src/", () => {
    const webFiles = walkFiles(WEB_SRC);
    const uiFiles = walkFiles(UI_SRC);
    const allFiles = [...webFiles, ...uiFiles];

    for (const file of allFiles) {
      expect(file, "No test files inside src/").not.toMatch(/\.test\.(ts|tsx)$/);
      if (!/\.(ts|tsx)$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/from\s+["']@muejam\/db["']/);
      expect(text, file).not.toMatch(/from\s+["']mediabunny["']/);
      expect(text, file).not.toContain("style={{");
    }
  });

  it("enforces hooks <= 60 LOC and JSX layout components <= 150 LOC", () => {
    const webFiles = walkFiles(WEB_SRC);
    for (const file of webFiles) {
      const normalized = file.replaceAll("\\", "/");
      const lines = readFileSync(file, "utf8").split(/\r?\n/).length;
      if (/\/use-[^/]+\.ts$/.test(normalized)) {
        expect(lines, `Hook exceeds 60 LOC: ${normalized} (${lines})`).toBeLessThanOrEqual(60);
      }
      if (/\/features\/.+\.tsx$/.test(normalized)) {
        expect(lines, `JSX layout exceeds 150 LOC: ${normalized} (${lines})`).toBeLessThanOrEqual(
          150,
        );
      }
    }
  });

  it("keeps studio.html free of inline <style> tags and media-engine audio-worklet free of mediabunny", () => {
    const studioHtml = readFileSync(join(REPO_ROOT, "apps/web/studio.html"), "utf8");
    expect(studioHtml).not.toMatch(/<style\b/i);

    const workletFiles = walkFiles(join(REPO_ROOT, "packages/media-engine/src/audio/worklet"));
    for (const file of workletFiles) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/from\s+["']mediabunny["']/);
      expect(text, file).not.toMatch(/from\s+["']node:/);
    }
  });
});
