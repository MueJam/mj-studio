import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getAdminCopy } from "../../src/modules/admin/admin-copy";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const ADMIN_MODULE_DIR = join(WEB_ROOT, "src/modules/admin");
const ADMIN_APP_DIR = join(WEB_ROOT, "src/app/(admin)");
const PHYSICAL_DIR = /\b(?:ml|mr|pl|pr|left|right|text-left|text-right|border-l|border-r)-/;

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

function assertAdminFile(file: string): void {
  const content = readFileSync(file, "utf8");
  const lines = content.split(/\r?\n/).length;
  const cap = file.endsWith(".tsx") ? 150 : 400;
  expect(lines, `${file} (${lines} lines)`).toBeLessThanOrEqual(cap);
  expect(content, `${file} inline style`).not.toContain("style={{");
  expect(content, `${file} @muejam/ui`).not.toContain("@muejam/ui");
  expect(content, `${file} broken receipt img`).not.toMatch(/<img\b/i);
  if (file.endsWith(".tsx")) {
    expect(PHYSICAL_DIR.test(content), `${file} physical dir class`).toBe(false);
  }
  const isErrorOrNotFound =
    file.includes("(admin)") && (file.endsWith("error.tsx") || file.endsWith("not-found.tsx"));
  if (isErrorOrNotFound) {
    expect(content, `${file} must not nest <main>`).not.toMatch(/<main\b/);
    expect(content, `${file} must read locale from usePathname`).toContain("usePathname");
  }
}

describe("T-068 admin copy parity, static guards & isolation boundaries", () => {
  it("has complete EN/AR key parity with non-empty values", () => {
    const en = getAdminCopy("en");
    const ar = getAdminCopy("ar");
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(en[key].trim().length, `en.${key}`).toBeGreaterThan(0);
      expect(ar[key].trim().length, `ar.${key}`).toBeGreaterThan(0);
    }
  });

  it("enforces LOC, zero inline styles, no broken receipt <img> & cross-root <a> links", () => {
    for (const file of [...listFiles(ADMIN_MODULE_DIR), ...listFiles(ADMIN_APP_DIR)]) {
      assertAdminFile(file);
    }
    const sidebar = readFileSync(
      join(WEB_ROOT, "src/modules/account/shell/workspace-sidebar.tsx"),
      "utf8",
    );
    const moreNav = readFileSync(
      join(WEB_ROOT, "src/modules/account/shell/workspace-more-nav.tsx"),
      "utf8",
    );
    expect(sidebar).not.toContain("next/link");
    expect(moreNav).not.toContain("next/link");
  });
});
