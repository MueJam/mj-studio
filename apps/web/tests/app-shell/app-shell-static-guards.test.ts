import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WEB_ROOT } from "../routes/next-foundation-helpers";

function walk(target: string): string[] {
  const stats = statSync(target);
  if (stats.isFile()) return [target];
  return readdirSync(target).flatMap((entry) => walk(join(target, entry)));
}

function collectFiles(): string[] {
  return [
    ...walk(resolve(WEB_ROOT, "src/components/patterns")),
    ...walk(resolve(WEB_ROOT, "src/modules/account/shell")),
    ...walk(resolve(WEB_ROOT, "src/app/(app)")),
  ].filter((file) => /\.(ts|tsx)$/.test(file));
}

describe("T-064 app-shell CSP, RTL, LOC & hard-nav static guards", () => {
  it("keeps patterns, shell, and (app) free of inline styles, hex colors, @muejam/ui, and physical directions", () => {
    const physical =
      /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b))/;
    for (const file of collectFiles()) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      expect(source, rel).not.toMatch(/\bstyle\s*=\s*\{/);
      expect(source, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(source, rel).not.toMatch(/from\s+["']@muejam\/ui(?:\/[^"']*)?["']/);
      expect(source, rel).not.toMatch(/\bdangerouslySetInnerHTML\b/);
      expect(source, rel).not.toMatch(physical);
      expect(source, rel).not.toMatch(/<Link\b[^>]*href=[^>]*studio/);
    }
  });

  it("keeps .tsx files <= 150 LOC and .ts files <= 400 LOC", () => {
    for (const file of collectFiles()) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const lines = readFileSync(file, "utf8").split(/\r?\n/).length;
      if (file.endsWith(".tsx")) {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(150);
      } else {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(400);
      }
    }
  });
});
