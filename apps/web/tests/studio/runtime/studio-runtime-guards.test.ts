import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const WEB_ROOT = resolve(import.meta.dirname, "../../..");

function walk(dir: string): string[] {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("T-069 studio-runtime & isolated route static guards", () => {
  it("keeps studio-runtime free of UI chrome, features/, app/, modules/, @muejam/ui, and @muejam/db", () => {
    const files = walk(resolve(WEB_ROOT, "src/studio-runtime")).filter((f) =>
      /\.(ts|tsx)$/.test(f),
    );
    expect(files.length).toBeGreaterThan(100);
    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const src = readFileSync(file, "utf8");
      expect(src, rel).not.toMatch(/from\s+["']@muejam\/db/);
      expect(src, rel).not.toMatch(/from\s+["']@muejam\/ui/);
      expect(src, rel).not.toMatch(/\/features\//);
      expect(src, rel).not.toMatch(/\/modules\//);
      expect(src, rel).not.toMatch(/\/app\//);
      expect(file, rel).not.toMatch(/\.test\./);
      const lines = src.split(/\r?\n/).length;
      expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(400);
    }
  });

  it("enforces Cairo Print zero-inline-style, zero-hex, logical RTL, and 150-LOC .tsx caps on new Studio routes/modules", () => {
    const files = [
      ...walk(resolve(WEB_ROOT, "src/modules/studio")),
      ...walk(resolve(WEB_ROOT, "src/app/(studio)")),
    ].filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(8);
    const physical =
      /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b)|-?(?:left|right)-)/;
    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const src = readFileSync(file, "utf8");
      expect(src, rel).not.toMatch(/\bstyle\s*=\s*\{/);
      expect(src, rel).not.toMatch(/\bdangerouslySetInnerHTML\b/);
      expect(src, rel).not.toMatch(/from\s+["']@muejam\/ui/);
      expect(src, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, rel).not.toMatch(/<svg\b/);
      expect(src, rel).not.toMatch(physical);
      const lines = src.split(/\r?\n/).length;
      if (file.endsWith(".tsx")) {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(150);
      } else {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(400);
      }
    }
  });
});
