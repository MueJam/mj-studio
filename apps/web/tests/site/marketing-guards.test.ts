import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WEB_ROOT } from "../routes/next-foundation-helpers";

function walk(target: string): string[] {
  const stats = statSync(target);
  if (stats.isFile()) return [target];
  return readdirSync(target).flatMap((entry) => walk(join(target, entry)));
}

const SCANNED_DIRS = [
  "src/app/(site)",
  "src/modules/marketing/pages",
  "src/modules/marketing/sections",
];

const GATED_ROUTE_PATTERNS = [
  /["'`]\/(?:(?:ar|en)\/)?speak(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?enhance(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?publish(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?creators(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?contact(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?legal(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?privacy(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?terms(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?demo(?:[/?#"']|$)/,
  /["'`]\/(?:(?:ar|en)\/)?ai-demo(?:[/?#"']|$)/,
];

const CROSS_GROUP_LINK_PATTERN =
  /<Link\b[^>]*href=\{?[^}]*["'`]\/(?:(?:ar|en)\/)?(?:studio|sign-in|sign-up|forgot-password|projects)(?:[/?#"']|$)/;

const PHYSICAL_DIR_PATTERN =
  /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b))/;

function scannedFiles(): string[] {
  return SCANNED_DIRS.flatMap((dir) => walk(resolve(WEB_ROOT, dir))).filter((file) =>
    /\.(ts|tsx)$/.test(file),
  );
}

describe("T-061 marketing static guards (Cairo Print, CSP, RTL, route boundaries)", () => {
  it("enforces LOC caps (.tsx <= 150, .ts <= 400)", () => {
    const files = scannedFiles();
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const lines = readFileSync(file, "utf8").split(/\r?\n/).length;
      const cap = file.endsWith(".tsx") ? 150 : 400;
      expect(lines, `${rel} (${lines} lines > ${cap})`).toBeLessThanOrEqual(cap);
    }
  });

  it("forbids legacy UI, inline styles, hex colors, raw SVG, dangerouslySetInnerHTML and physical directional classes", () => {
    for (const file of scannedFiles()) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      expect(source, rel).not.toMatch(/from\s+["']@muejam\/ui(?:\/[^"']*)?["']/);
      expect(source, rel).not.toMatch(/\bstyle\s*=\s*\{/);
      expect(source, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(source, rel).not.toMatch(/<svg\b/);
      expect(source, rel).not.toMatch(/\bdangerouslySetInnerHTML\b/);
      expect(source, rel).not.toMatch(PHYSICAL_DIR_PATTERN);
    }
  });

  it("keeps gated routes unlinked and uses plain <a> for cross-group navigation", () => {
    for (const file of scannedFiles()) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      for (const pattern of GATED_ROUTE_PATTERNS) {
        expect(source, `${rel} matched gated route ${pattern}`).not.toMatch(pattern);
      }
      expect(source, `${rel} used <Link> to cross route groups`).not.toMatch(
        CROSS_GROUP_LINK_PATTERN,
      );
    }
  });

  it("renders <main> strictly once in (site)/[locale]/layout.tsx", () => {
    for (const file of scannedFiles()) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      if (rel === "src/app/(site)/[locale]/layout.tsx") {
        expect(source.match(/<main\b/g) ?? [], rel).toHaveLength(1);
        expect(source, rel).toContain('data-surface="site"');
        expect(source, rel).toMatch(/components\/ui\/runtime-style-guard"/);
      } else {
        expect(source, `${rel} must not render a nested <main>`).not.toMatch(/<main\b/);
      }
    }
  });
});
