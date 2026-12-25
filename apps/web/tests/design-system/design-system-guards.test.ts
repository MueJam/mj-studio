import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WEB_ROOT } from "../routes/next-foundation-helpers";

function walk(target: string): string[] {
  const stats = statSync(target);
  if (stats.isFile()) return [target];
  return readdirSync(target).flatMap((entry) => walk(join(target, entry)));
}

const SCANNED_DIRS = ["src/components/ui", "src/styles", "src/app/(design-system-harness)"];
const SCANNED_FILES = [
  "src/lib/cx.ts",
  "src/lib/motion.ts",
  "src/app/global-not-found.tsx",
  "src/app/global-error.tsx",
  "src/app/(site)/[locale]/layout.tsx",
  "src/app/(auth)/[locale]/layout.tsx",
  "src/app/(app)/[locale]/layout.tsx",
  "src/app/(studio)/[locale]/layout.tsx",
];

function scannedCodeFiles(): string[] {
  const files = [
    ...SCANNED_DIRS.flatMap((dir) => walk(resolve(WEB_ROOT, dir))),
    ...SCANNED_FILES.map((file) => resolve(WEB_ROOT, file)),
  ];
  return files.filter((file) => /\.(ts|tsx)$/.test(file));
}

describe("T-057 architecture, CSP and RTL static guards", () => {
  it("keeps new design-system code free of legacy UI, inline styles, raw SVG, hex colors and external fonts", () => {
    for (const file of scannedCodeFiles()) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      expect(source, rel).not.toMatch(/from\s+["']@muejam\/ui(?:\/[^"']*)?["']/);
      expect(source, rel).not.toMatch(/\bstyle\s*=\s*\{/);
      expect(source, rel).not.toMatch(/\bdangerouslySetInnerHTML\b/);
      expect(source, rel).not.toMatch(/<svg\b/);
      expect(source, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(source, rel).not.toMatch(/next\/font\/google/);
      expect(source, rel).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
      expect(source, rel).not.toMatch(/@fontsource/);
    }
  });

  it("uses logical Tailwind utilities instead of physical left/right layout classes", () => {
    const physical =
      /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b))/;
    for (const file of scannedCodeFiles()) {
      if (file.endsWith("styles.ts") || file.endsWith("base.css")) continue;
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      expect(source, rel).not.toMatch(physical);
    }
  });

  it("keeps component and harness files under the repository soft LOC cap", () => {
    for (const file of [
      ...scannedCodeFiles(),
      resolve(WEB_ROOT, "src/styles/tokens.css"),
      resolve(WEB_ROOT, "src/styles/foundation.css"),
    ]) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/).length;
      expect(lines, relative(WEB_ROOT, file)).toBeLessThanOrEqual(400);
    }
  });

  it("keeps declarative JSX component files within the 150 LOC app cap", () => {
    const componentFiles = [
      ...walk(resolve(WEB_ROOT, "src/components/ui")),
      ...walk(resolve(WEB_ROOT, "src/app/(design-system-harness)")),
    ].filter((file) => file.endsWith(".tsx"));
    expect(componentFiles.length).toBeGreaterThan(0);
    for (const file of componentFiles) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/).length;
      expect(lines, relative(WEB_ROOT, file)).toBeLessThanOrEqual(150);
    }
  });

  it("imports RuntimeStyleGuard directly in layouts and global boundaries to avoid barrel JS", () => {
    for (const file of [
      "src/app/(site)/[locale]/layout.tsx",
      "src/app/(auth)/[locale]/layout.tsx",
      "src/app/(app)/[locale]/layout.tsx",
      "src/app/(studio)/[locale]/layout.tsx",
      "src/app/(design-system-harness)/[locale]/layout.tsx",
      "src/app/global-not-found.tsx",
      "src/app/global-error.tsx",
    ]) {
      const source = readFileSync(resolve(WEB_ROOT, file), "utf8");
      expect(source, file).toMatch(/components\/ui\/runtime-style-guard"/);
      expect(source, file).not.toMatch(/import \{[^}]*RuntimeStyleGuard[^}]*\} from "[^"]*\/ui"/);
    }
  });

  it("uses Lucide icons only in new UI and preserves zero legacy CSS imports", () => {
    const files = scannedCodeFiles();
    const lucideUsers = files.filter((file) =>
      readFileSync(file, "utf8").includes('from "lucide-react"'),
    );
    expect(lucideUsers.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toContain("@muejam/ui");
    }
  });
});
