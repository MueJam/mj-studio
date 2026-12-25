import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getAuthCopy } from "../../src/modules/auth/auth-copy";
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
  expect(source, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  expect(source, rel).not.toMatch(/\blocalStorage\b|\bsessionStorage\b/);
  expect(source, rel).not.toMatch(/from\s+["']@muejam\/ui/);
  expect(source, rel).not.toMatch(physical);
}

describe("T-062 auth copy parity, honesty and static design guards", () => {
  it("keeps AR and EN auth copy keys identical and free of banned claims or placeholders", () => {
    const en = getAuthCopy("en");
    const ar = getAuthCopy("ar");
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(String(en[key]).trim().length, `en.${key}`).toBeGreaterThan(0);
      expect(String(ar[key]).trim().length, `ar.${key}`).toBeGreaterThan(0);
    }
    const combined = JSON.stringify({ en, ar });
    expect(combined).not.toMatch(
      /waitlist|early access|founding|pilot|continue with google|sign in with github|lorem/i,
    );
    expect(combined).not.toMatch(/\/privacy|\/terms/);
  });

  it("keeps auth module and route files CSP-safe, RTL-logical, and within LOC caps", () => {
    const dirs = [
      resolve(WEB_ROOT, "src/modules/auth"),
      resolve(WEB_ROOT, "src/app/(auth)/[locale]/(auth)"),
      resolve(WEB_ROOT, "src/app/(auth)/[locale]/not-found.tsx"),
      resolve(WEB_ROOT, "src/app/(app)/[locale]/not-found.tsx"),
      resolve(WEB_ROOT, "src/app/(studio)/[locale]/not-found.tsx"),
      resolve(WEB_ROOT, "src/app/(site)/[locale]/not-found.tsx"),
      resolve(WEB_ROOT, "src/app/global-error.tsx"),
    ];
    const files = dirs.flatMap((entry) => walk(entry)).filter((file) => /\.(ts|tsx)$/.test(file));
    for (const file of files) assertFileGuards(file);
  });
});
