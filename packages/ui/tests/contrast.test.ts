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
    if (key !== undefined && value !== undefined) map[key] = value.toLowerCase();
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

function contrastRatio(fg: string, bg: string): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mustPair(palette: Record<string, string>, fg: string, bg: string): number {
  const fgColor = palette[fg];
  const bgColor = palette[bg];
  if (fgColor === undefined || bgColor === undefined)
    throw new Error(`Missing token pair: ${fg} on ${bg}`);
  return contrastRatio(fgColor, bgColor);
}

const lightPalette = extractHexBlock(
  tokensCss,
  ':root,\n[data-theme="light"] {',
  '[data-theme="dark"] {',
);
const darkPalette = extractHexBlock(tokensCss, '[data-theme="dark"] {', "*,");

describe("@muejam/ui real tokens.css WCAG contrast (MJw Neo-Cairo default + darkroom optional)", () => {
  it("Neo-Cairo Paper/Iris light tokens meet >= 4.5:1 text and >= 3:1 accent contrast", () => {
    for (const [fg, bg] of [
      ["text-primary", "bg-canvas"],
      ["text-primary", "bg-surface"],
      ["text-primary", "bg-elevated"],
      ["text-muted", "bg-surface"],
      ["text-on-accent", "accent-clay"],
      ["text-on-accent", "accent-cobalt"],
      ["text-on-accent", "accent-iris"],
    ] as const) {
      expect(mustPair(lightPalette, fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(mustPair(lightPalette, "accent-iris", "bg-surface")).toBeGreaterThanOrEqual(4.5);
    expect(mustPair(lightPalette, "accent-cobalt", "bg-surface")).toBeGreaterThanOrEqual(3.0);
    for (const track of ["track-main", "track-overlay", "track-audio", "track-caption"] as const) {
      expect(
        mustPair(lightPalette, "text-primary", track),
        `text on ${track}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("optional Darkroom tokens meet >= 4.5:1 text and >= 3:1 accent contrast", () => {
    for (const [fg, bg] of [
      ["text-primary", "bg-canvas"],
      ["text-primary", "bg-surface"],
      ["text-primary", "bg-elevated"],
      ["text-muted", "bg-surface"],
      ["text-on-accent", "accent-clay"],
      ["text-on-accent", "accent-cobalt"],
    ] as const) {
      expect(mustPair(darkPalette, fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(mustPair(darkPalette, "accent-clay", "bg-surface")).toBeGreaterThanOrEqual(3.0);
    expect(mustPair(darkPalette, "accent-cobalt", "bg-surface")).toBeGreaterThanOrEqual(3.0);
    for (const track of ["track-main", "track-overlay", "track-audio", "track-caption"] as const) {
      expect(
        mustPair(darkPalette, "text-primary", track),
        `text on ${track}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
