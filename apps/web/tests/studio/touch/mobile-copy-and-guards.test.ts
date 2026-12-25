import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getMobileStudioCopy } from "../../../src/modules/studio/mobile/mobile-copy";
import { WEB_ROOT } from "../../routes/next-foundation-helpers";

function walk(dir: string): string[] {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("T-071 mobile copy parity & static guards", () => {
  it("maintains exact EN/AR key parity with non-empty strings", () => {
    const en = getMobileStudioCopy("en");
    const ar = getMobileStudioCopy("ar");
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    for (const [key, val] of Object.entries(ar)) {
      expect(typeof val === "string" && val.trim().length > 0, `ar.${key}`).toBe(true);
    }
  });

  it("enforces strict (studio) isolation, zero inline styles/hex, logical RTL, and LOC caps", () => {
    const files = [
      ...walk(resolve(WEB_ROOT, "src/modules/studio/touch")),
      ...walk(resolve(WEB_ROOT, "src/modules/studio/mobile")),
    ].filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(10);
    const physicalTw =
      /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b)|-?(?:left|right)-)/;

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
      expect(src, rel).not.toMatch(physicalTw);
      const lines = src.split(/\r?\n/).length;
      if (file.endsWith(".tsx")) {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(150);
      } else {
        expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(400);
      }
    }
  });
});
