import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getCreationCopy } from "../../src/modules/creation/creation-copy";
import { getProjectsCopy } from "../../src/modules/projects/projects-copy";
import { WEB_ROOT } from "../routes/next-foundation-helpers";

function walk(target: string): string[] {
  const stats = statSync(target);
  if (stats.isFile()) return [target];
  return readdirSync(target).flatMap((entry) => walk(join(target, entry)));
}

function assertSourceGuards(file: string): void {
  const physical =
    /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b))/;
  const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
  const source = readFileSync(file, "utf8");
  const lines = source.split(/\r?\n/).length;
  expect(lines, `${rel} LOC`).toBeLessThanOrEqual(file.endsWith(".tsx") ? 150 : 400);
  expect(source, rel).not.toMatch(/\bstyle\s*=\s*\{/);
  expect(source, rel).not.toMatch(/\bdangerouslySetInnerHTML\b/);
  expect(source, rel).not.toMatch(/<svg\b/);
  expect(source, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  expect(source, rel).not.toMatch(/from\s+["']@muejam\/ui/);
  expect(source, rel).not.toMatch(physical);
  // Cross-surface routes MUST use plain <a> / window.location.assign, never next/link.
  expect(source, `${rel} cross-surface Link`).not.toMatch(
    /<Link\b[^>]*href=\{?[`"'][^`"']*\/(?:studio|pricing|sign-in)\b/,
  );
}

describe("T-065 copy parity, LOC caps, CSP, RTL, and cross-surface link guards", () => {
  it("keeps AR/EN keys identical across projects-copy and creation-copy", () => {
    expect(Object.keys(getProjectsCopy("ar")).sort()).toEqual(
      Object.keys(getProjectsCopy("en")).sort(),
    );
    expect(Object.keys(getProjectsCopy("ar").categoryLabels).sort()).toEqual(
      Object.keys(getProjectsCopy("en").categoryLabels).sort(),
    );
    expect(Object.keys(getCreationCopy("ar")).sort()).toEqual(
      Object.keys(getCreationCopy("en")).sort(),
    );
  });

  it("enforces CSP, RTL-logical, LOC, and hard-nav invariants across all T-065 files", () => {
    const dirs = [
      resolve(WEB_ROOT, "src/modules/projects"),
      resolve(WEB_ROOT, "src/modules/creation"),
      resolve(WEB_ROOT, "src/app/(app)/[locale]/(workspace)/projects"),
      resolve(WEB_ROOT, "src/app/(app)/[locale]/(workspace)/templates"),
    ];
    const files = dirs.flatMap((entry) => walk(entry)).filter((file) => /\.(ts|tsx)$/.test(file));
    for (const file of files) assertSourceGuards(file);
  });
});
