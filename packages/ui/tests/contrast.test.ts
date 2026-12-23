import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TOKENS_PATH = join(fileURLToPath(new URL("..", import.meta.url)), "src/tokens.css");
const tokensCss = readFileSync(TOKENS_PATH, "utf8");

function extractHexBlock(
  css: string,
  startMarker: string,
  endMarker: string,
): Record<string, string> {
  const start = css.indexOf(startMarker);
  if (start === -1) throw new Error(`Missing CSS marker: ${startMarker}`);
  const end = css.indexOf(endMarker, start);
  const block = css.slice(start, end === -1 ? undefined : end);
  const map: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    const key = match[1];
    const value = match[2];
    if (key !== undefined && value !== undefined) {
      map[key] = value.toLowerCase();
    }
  }
  return map;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function extractOklchBlock(
  css: string,
  startMarker: string,
  endMarker?: string,
): Record<string, string> {
  const start = css.indexOf(startMarker);
  if (start === -1) throw new Error(`Missing CSS marker: ${startMarker}`);
  const end = endMarker !== undefined ? css.indexOf(endMarker, start) : -1;
  const block = css.slice(start, end === -1 ? undefined : end);
  const map: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z-]+):\s*(oklch\([^)]+\))\s*;/g)) {
    const key = match[1];
    const value = match[2];
    if (key !== undefined && value !== undefined) map[key] = value;
  }
  return map;
}

function oklchToLuminance(oklchStr: string): number {
  const match = oklchStr.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)/);
  if (match === null) throw new Error(`Invalid oklch() token: ${oklchStr}`);
  const rawL = Number(match[1]);
  const L = match[2] === "%" ? rawL / 100 : rawL;
  const C = Number(match[3]);
  const hRad = (Number(match[4]) * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;

  const r = Math.min(1, Math.max(0, 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_));
  const g = Math.min(1, Math.max(0, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_));
  const bl = Math.min(1, Math.max(0, -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_));
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function colorLuminance(color: string): number {
  return color.startsWith("oklch(") ? oklchToLuminance(color) : luminance(color);
}

function contrastRatio(fg: string, bg: string): number {
  const a = colorLuminance(fg);
  const b = colorLuminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mustPair(palette: Record<string, string>, fg: string, bg: string): number {
  const fgColor = palette[fg];
  const bgColor = palette[bg];
  if (fgColor === undefined || bgColor === undefined) {
    throw new Error(`Missing token pair: ${fg} on ${bg}`);
  }
  return contrastRatio(fgColor, bgColor);
}

const darkPalette = extractHexBlock(tokensCss, ":root,", '[data-theme="light"] {');
const lightPalette = extractHexBlock(tokensCss, '[data-theme="light"] {', "@supports");
const supportsStart = tokensCss.indexOf("@supports (color: oklch(0 0 0))");
const supportsCss = supportsStart === -1 ? "" : tokensCss.slice(supportsStart);
const darkOklchPalette = {
  ...darkPalette,
  ...extractOklchBlock(supportsCss, ":root,", '[data-theme="light"] {'),
};
const lightOklchPalette = {
  ...lightPalette,
  ...extractOklchBlock(supportsCss, '[data-theme="light"] {', "*,"),
};

describe("@muejam/ui real tokens.css WCAG contrast (darkroom + paper light)", () => {
  it("darkroom hex fallbacks & oklch() overrides meet >= 4.5:1 text and >= 3:1 accent contrast", () => {
    for (const pal of [darkPalette, darkOklchPalette]) {
      expect(mustPair(pal, "text-primary", "bg-canvas")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "bg-surface")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "bg-elevated")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-muted", "bg-surface")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-on-accent", "accent-clay")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-on-accent", "accent-cobalt")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "accent-clay", "bg-surface")).toBeGreaterThanOrEqual(3.0);
      expect(mustPair(pal, "accent-cobalt", "bg-surface")).toBeGreaterThanOrEqual(3.0);
      expect(mustPair(pal, "text-primary", "track-main")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "track-overlay")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "track-audio")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "track-caption")).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("paper/iris light hex fallbacks & oklch() overrides meet >= 4.5:1 text and >= 3:1 accent contrast", () => {
    for (const pal of [lightPalette, lightOklchPalette]) {
      expect(mustPair(pal, "text-primary", "bg-canvas")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "bg-surface")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "bg-elevated")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-muted", "bg-surface")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-on-accent", "accent-clay")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-on-accent", "accent-cobalt")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-on-accent", "accent-iris")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "accent-iris", "bg-surface")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "track-main")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "track-overlay")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "track-audio")).toBeGreaterThanOrEqual(4.5);
      expect(mustPair(pal, "text-primary", "track-caption")).toBeGreaterThanOrEqual(4.5);
    }
  });
});
