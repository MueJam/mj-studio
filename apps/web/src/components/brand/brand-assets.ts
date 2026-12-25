export type BrandMarkVariant =
  | "color"
  | "mono-dark"
  | "mono-light"
  | "glyph-iris"
  | "glyph-ink"
  | "glyph-paper";

export type BrandWordmarkTone = "dark" | "light";

export type BrandLockupVariant = "color" | "light" | "mono-dark" | "mono-light";

export type BrandMarkSize = "sm" | "md" | "lg";
export type BrandWordmarkSize = "sm" | "md" | "lg";

export interface BrandSvgMeta {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

export const BRAND_MARK_ASSETS: Readonly<Record<BrandMarkVariant, BrandSvgMeta>> = {
  color: { src: "/brand/mark-color.svg", width: 512, height: 512 },
  "mono-dark": { src: "/brand/mark-mono-dark.svg", width: 512, height: 512 },
  "mono-light": { src: "/brand/mark-mono-light.svg", width: 512, height: 512 },
  "glyph-iris": { src: "/brand/mark-glyph-iris.svg", width: 440, height: 344 },
  "glyph-ink": { src: "/brand/mark-glyph-ink.svg", width: 440, height: 344 },
  "glyph-paper": { src: "/brand/mark-glyph-paper.svg", width: 440, height: 344 },
};

export const BRAND_WORDMARK_ASSETS: Readonly<Record<BrandWordmarkTone, BrandSvgMeta>> = {
  dark: { src: "/brand/wordmark-dark.svg", width: 908, height: 248 },
  light: { src: "/brand/wordmark-light.svg", width: 908, height: 248 },
};

export const BRAND_LOCKUP_ASSETS: Readonly<Record<BrandLockupVariant, BrandSvgMeta>> = {
  color: { src: "/brand/lockup-horizontal-color.svg", width: 1020, height: 264 },
  light: { src: "/brand/lockup-horizontal-light.svg", width: 1020, height: 264 },
  "mono-dark": { src: "/brand/lockup-horizontal-mono-dark.svg", width: 1020, height: 264 },
  "mono-light": { src: "/brand/lockup-horizontal-mono-light.svg", width: 1020, height: 264 },
};

export const BRAND_ICON_PNGS = {
  appleTouch: { src: "/apple-touch-icon.png", width: 180, height: 180 },
  icon192: { src: "/brand/icon-192.png", width: 192, height: 192 },
  icon512: { src: "/brand/icon-512.png", width: 512, height: 512 },
  maskable512: { src: "/brand/icon-maskable-512.png", width: 512, height: 512 },
} as const;
