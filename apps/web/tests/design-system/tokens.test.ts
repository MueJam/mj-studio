import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, WEB_ROOT } from "../routes/next-foundation-helpers";

function readWeb(rel: string): string {
  return readFileSync(resolve(WEB_ROOT, rel), "utf8");
}

describe("T-057 Cairo Print token and font contract", () => {
  it("ships Tailwind 4 @theme tokens for palette, type, spacing, radii, focus, status and motion", () => {
    const tokens = readWeb("src/styles/tokens.css");
    const foundation = readWeb("src/styles/foundation.css");
    expect(foundation).toContain('@import "tailwindcss"');
    expect(foundation).toContain('@import "./tokens.css"');
    expect(tokens).toContain("@theme static");
    for (const token of [
      "--color-paper",
      "--color-ink",
      "--color-iris",
      "--color-cairo-blue",
      "--color-oxblood",
      "--color-night",
      "--color-focus",
      "--color-status-error-fg",
      "--color-status-success-fg",
      "--color-status-warning-fg",
      "--color-status-info-fg",
      "--color-status-offline-fg",
      "--font-sans",
      "--font-mono",
      "--text-display",
      "--text-h1",
      "--text-h2",
      "--text-h3",
      "--text-body",
      "--text-label",
      "--spacing: 0.25rem",
      "--radius-xs",
      "--radius-pill",
      "--focus-ring-width: 2px",
      "--focus-ring-offset",
      "--motion-duration-fast",
      "--motion-duration-base",
      "--motion-duration-slow",
      "--ease-standard",
    ]) {
      expect(tokens, token).toContain(token);
    }
    expect(tokens).toContain('[data-surface="studio"][data-theme="dark"]');
    expect(tokens).toContain("--color-focus: #d5c9ff");
    expect(foundation).toContain("prefers-reduced-motion: reduce");
    expect(foundation).not.toContain("Instrument");
    expect(foundation).toContain(":focus-visible");
  });

  it("self-hosts Alexandria Arabic/Latin and JetBrains Mono via next/font/local only", () => {
    const fonts = readWeb("src/styles/fonts.ts");
    expect(fonts).toContain('from "next/font/local"');
    expect(fonts).not.toContain("next/font/google");
    expect(fonts).not.toContain("fonts.googleapis");
    expect(fonts).not.toContain("fonts.gstatic");
    expect(fonts.match(/localFont\(/g)?.length).toBe(3);
    expect(fonts).toContain("alexandria-arabic-wght-normal.woff2");
    expect(fonts).toContain("alexandria-latin-wght-normal.woff2");
    expect(fonts).toContain("jetbrains-mono-latin-400-normal.woff2");
    expect(fonts).toContain('variable: "--font-alexandria-arabic"');
    expect(fonts).toContain('variable: "--font-alexandria-latin"');
    expect(fonts).toContain('variable: "--font-jetbrains-mono"');
    expect(fonts).toContain("unicode-range");

    for (const file of [
      "src/styles/fonts/alexandria-arabic-wght-normal.woff2",
      "src/styles/fonts/alexandria-latin-wght-normal.woff2",
      "src/styles/fonts/jetbrains-mono-latin-400-normal.woff2",
      "src/styles/fonts/LICENSE-alexandria.txt",
      "src/styles/fonts/LICENSE-jetbrains-mono.txt",
    ]) {
      const full = resolve(WEB_ROOT, file);
      expect(existsSync(full), file).toBe(true);
      expect(statSync(full).size, file).toBeLessThan(500 * 1024);
    }
  });

  it("wires font variables into every root layout and global document boundary", () => {
    for (const layout of [
      "src/app/(site)/[locale]/layout.tsx",
      "src/app/(auth)/[locale]/layout.tsx",
      "src/app/(app)/[locale]/layout.tsx",
      "src/app/(studio)/[locale]/layout.tsx",
      "src/app/(design-system-harness)/[locale]/layout.tsx",
    ]) {
      const source = readWeb(layout);
      expect(source, layout).toContain("fontVariables");
      expect(source, layout).toContain("className={fontVariables}");
      expect(source, layout).toContain("foundation.css");
    }
    for (const file of ["src/app/global-not-found.tsx", "src/app/global-error.tsx"]) {
      const source = readWeb(file);
      expect(source, file).toContain("fontVariables");
      expect(source, file).toContain("className={fontVariables}");
      expect(source, file).toContain("foundation.css");
    }
    const biome = JSON.parse(readFileSync(resolve(REPO_ROOT, "biome.json"), "utf8")) as {
      css?: { parser?: { tailwindDirectives?: boolean } };
    };
    expect(biome.css?.parser?.tailwindDirectives).toBe(true);
  });

  it("keeps motion helper constants in parity with CSS motion tokens", () => {
    const tokens = readWeb("src/styles/tokens.css");
    const motion = readWeb("src/lib/motion.ts");
    expect(tokens).toContain("--motion-duration-fast: 120ms");
    expect(tokens).toContain("--motion-duration-base: 180ms");
    expect(tokens).toContain("--motion-duration-slow: 280ms");
    expect(tokens).toContain("--ease-standard: cubic-bezier(0.2, 0, 0, 1)");
    expect(motion).toContain("MOTION_DURATION_FAST_MS = 120");
    expect(motion).toContain("MOTION_DURATION_BASE_MS = 180");
    expect(motion).toContain("MOTION_DURATION_SLOW_MS = 280");
    expect(motion).toContain('MOTION_EASE_STANDARD_CSS = "cubic-bezier(0.2, 0, 0, 1)"');
    expect(motion).toContain("prefers-reduced-motion: reduce");
  });
});
