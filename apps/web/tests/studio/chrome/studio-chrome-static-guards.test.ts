import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WEB_ROOT } from "../../routes/next-foundation-helpers";

function walk(dir: string): string[] {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const STUDIO_CODE_DIRS = [
  "src/modules/studio/chrome",
  "src/modules/studio/panels",
  "src/modules/studio/modals",
  "src/modules/studio/timeline",
];

describe("T-070 Studio desktop chrome static guards", () => {
  it("isolates modules/studio from @muejam/ui, features/studio, lib/i18n, content/, inline styles, hex, and physical classes", () => {
    const files = STUDIO_CODE_DIRS.flatMap((d) => walk(resolve(WEB_ROOT, d))).filter((f) =>
      /\.(ts|tsx)$/.test(f),
    );
    expect(files.length).toBeGreaterThan(25);
    const physicalTw =
      /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b))/;

    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const src = readFileSync(file, "utf8");
      expect(src, rel).not.toMatch(/from\s+["']@muejam\/ui/);
      expect(src, rel).not.toMatch(/features\/studio/);
      expect(src, rel).not.toMatch(/lib\/i18n/);
      expect(src, rel).not.toMatch(/\/content\//);
      expect(src, rel).not.toMatch(/\bstyle\s*=\s*\{/);
      expect(src, rel).not.toMatch(/<style\b/);
      expect(src, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, rel).not.toMatch(/ModalShell/);
      expect(src, rel).not.toMatch(/useState[^;]*currentTime/);
      expect(src, rel).not.toMatch(physicalTw);
      const lines = src.split(/\r?\n/).length;
      if (file.endsWith(".tsx")) {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(150);
      } else {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(400);
      }
    }
  });

  it("keeps src/styles/studio/*.module.css pure tokens with zero hex or physical left/right declarations", () => {
    const cssFiles = walk(resolve(WEB_ROOT, "src/styles/studio")).filter((f) =>
      f.endsWith(".module.css"),
    );
    expect(cssFiles.length).toBe(4);
    const physicalCss =
      /(?:^|[\s;{])(?:left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right)\s*:/;
    for (const file of cssFiles) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const src = readFileSync(file, "utf8");
      expect(src, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, rel).not.toMatch(physicalCss);
    }
  });
});
