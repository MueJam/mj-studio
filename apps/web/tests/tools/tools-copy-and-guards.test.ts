import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getToolsCopy } from "../../src/modules/tools/tools-copy";
import { WEB_ROOT } from "../routes/next-foundation-helpers";

function walk(target: string): string[] {
  const stats = statSync(target);
  if (stats.isFile()) return [target];
  return readdirSync(target).flatMap((entry) => walk(join(target, entry)));
}

function assertFileGuards(file: string): void {
  const physical =
    /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b))/;
  const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
  const source = readFileSync(file, "utf8");
  const lines = source.split(/\r?\n/).length;
  expect(lines, `${rel} LOC`).toBeLessThanOrEqual(file.endsWith(".tsx") ? 150 : 400);
  expect(source, rel).not.toMatch(/\bstyle\s*=\s*\{/);
  expect(source, rel).not.toMatch(/\bdangerouslySetInnerHTML\b/);
  expect(source, rel).not.toMatch(/<svg\b/);
  expect(source, rel).not.toMatch(/<(?:img|audio|video)\b/);
  expect(source, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  expect(source, rel).not.toMatch(/from\s+["']@muejam\/ui/);
  expect(source, rel).not.toMatch(/features\/tools/);
  expect(source, rel).not.toMatch(physical);
  expect(source, `${rel} cross-surface Link`).not.toMatch(
    /<Link\b[^>]*href=\{?[`"'][^`"']*\/(?:studio|pricing|sign-in)\b/,
  );
  expect(source, `${rel} dead routes`).not.toMatch(/\/(?:privacy|terms|billing)\b/);
}

describe("T-066 AR/EN parity, LOC, CSP, shell isolation, and stock preview guards", () => {
  it("keeps AR/EN keys identical across tools-copy maps", () => {
    const ar = getToolsCopy("ar");
    const en = getToolsCopy("en");
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(ar.categoryLabels).sort()).toEqual(Object.keys(en.categoryLabels).sort());
    expect(Object.keys(ar.statusLabels).sort()).toEqual(Object.keys(en.statusLabels).sort());
  });

  it("enforces static CSP, RTL-logical, LOC, no-media-tag, and lazy-shell invariants", () => {
    const dirs = [
      resolve(WEB_ROOT, "src/modules/tools"),
      resolve(WEB_ROOT, "src/app/(app)/[locale]/(workspace)/tools"),
    ];
    const files = dirs.flatMap((entry) => walk(entry)).filter((file) => /\.(ts|tsx)$/.test(file));
    for (const file of files) assertFileGuards(file);

    const shellSource = readFileSync(
      resolve(WEB_ROOT, "src/modules/account/shell/workspace-shell.tsx"),
      "utf8",
    );
    expect(shellSource).not.toMatch(/modules\/tools/);
  });
});
