export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export interface BrandKitPalettePreset {
  readonly id: string;
  readonly primary: string;
  readonly accent: string;
  readonly background: string;
}

/**
 * Dedicated sample palette preset data for user-editable Brand Kits.
 * Validated via `isValidHexColor()` before painting onto `<canvas>` swatches.
 */
export const DEFAULT_PALETTE_PRESETS: readonly BrandKitPalettePreset[] = Object.freeze([
  { id: "cairo-iris", primary: "#1A1916", accent: "#4C1D95", background: "#F5F2EB" },
  { id: "nile-blue", primary: "#0F172A", accent: "#1D4ED8", background: "#F8FAFC" },
  { id: "editorial-ink", primary: "#18181B", accent: "#B45309", background: "#FAF7F2" },
]);

export const FONT_FAMILY_OPTIONS = Object.freeze([
  "IBM Plex Sans Arabic",
  "Cairo",
  "Tajawal",
  "Inter",
  "Readex Pro",
]);

export const CAPTION_PRESET_OPTIONS = Object.freeze([
  "clean-bottom",
  "bold-highlight",
  "editorial-box",
  "karaoke-pop",
]);

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR_PATTERN.test(value.trim());
}
