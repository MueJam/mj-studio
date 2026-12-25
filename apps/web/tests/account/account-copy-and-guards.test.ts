import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getBrandKitsCopy } from "../../src/modules/brand-kits/brand-kits-copy";
import {
  DEFAULT_PALETTE_PRESETS,
  isValidHexColor,
} from "../../src/modules/brand-kits/palette-presets";
import { getSettingsCopy } from "../../src/modules/settings/settings-copy";
import { getYoutubeCopy } from "../../src/modules/youtube/youtube-copy";
import { WEB_ROOT } from "../routes/next-foundation-helpers";

function walk(dir: string): string[] {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function assertCopyParity(name: string, en: Record<string, unknown>, ar: Record<string, unknown>) {
  expect(Object.keys(ar).sort(), `${name} keys`).toEqual(Object.keys(en).sort());
  for (const [key, val] of Object.entries(ar)) {
    if (typeof val === "string") {
      expect(val.trim().length, `${name}.ar.${key}`).toBeGreaterThan(0);
    } else if (val !== null && typeof val === "object") {
      const enSub = en[key] as Record<string, unknown>;
      expect(Object.keys(val).sort(), `${name}.${key} nested`).toEqual(Object.keys(enSub).sort());
    }
  }
}

describe("T-067 account copy parity & static guards", () => {
  it("maintains full EN/AR key parity across brand-kits, youtube, and settings", () => {
    assertCopyParity(
      "brand-kits",
      getBrandKitsCopy("en") as unknown as Record<string, unknown>,
      getBrandKitsCopy("ar") as unknown as Record<string, unknown>,
    );
    assertCopyParity(
      "youtube",
      getYoutubeCopy("en") as unknown as Record<string, unknown>,
      getYoutubeCopy("ar") as unknown as Record<string, unknown>,
    );
    assertCopyParity(
      "settings",
      getSettingsCopy("en") as unknown as Record<string, unknown>,
      getSettingsCopy("ar") as unknown as Record<string, unknown>,
    );
  });

  it("keeps palette-presets hex data strictly valid 6-digit hex", () => {
    for (const preset of DEFAULT_PALETTE_PRESETS) {
      expect(isValidHexColor(preset.primary)).toBe(true);
      expect(isValidHexColor(preset.accent)).toBe(true);
      expect(isValidHexColor(preset.background)).toBe(true);
    }
  });

  it("enforces zero inline styles, zero @muejam/ui, logical RTL, zero external QR leaks, hard nav, and LOC caps", () => {
    const dirs = [
      "src/modules/brand-kits",
      "src/modules/youtube",
      "src/modules/settings",
      "src/app/(app)/[locale]/(workspace)/brand-kits",
      "src/app/(app)/[locale]/(workspace)/youtube",
      "src/app/(app)/[locale]/(workspace)/settings",
    ];
    const files = dirs
      .flatMap((d) => walk(resolve(WEB_ROOT, d)))
      .filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(15);

    const physicalTw =
      /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b)|-?(?:left|right)-)/;

    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      const src = readFileSync(file, "utf8");
      expect(src, rel).not.toMatch(/from\s+["']@muejam\/ui/);
      expect(src, rel).not.toMatch(/\bstyle\s*=\s*\{/);
      expect(src, rel).not.toMatch(/<style\b/);
      expect(src, rel).not.toMatch(physicalTw);
      expect(src, rel).not.toMatch(/qrserver|chart\.googleapis/i);
      expect(src, rel).not.toMatch(/<Link\b[^>]*href=.*\/(pricing|studio)/);
      if (!rel.endsWith("palette-presets.ts") && !rel.endsWith("-copy.ts")) {
        expect(src, `${rel} hex literal`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      }
      const lines = src.split(/\r?\n/).length;
      if (file.endsWith(".tsx")) expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(150);
      else expect(lines, `${rel} (${lines} LOC)`).toBeLessThanOrEqual(400);
    }
  });
});
