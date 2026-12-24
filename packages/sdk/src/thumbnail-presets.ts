import { AspectRatioPreset } from "./timeline";

export const THUMBNAIL_PRESET_IDS = [
  "youtube-landscape",
  "shorts-vertical",
  "square-social",
] as const;

export type ThumbnailPresetId = (typeof THUMBNAIL_PRESET_IDS)[number];

export interface ThumbnailSafeZoneTokens {
  readonly insetLeftPx: number;
  readonly insetRightPx: number;
  readonly insetTopPx: number;
  readonly insetBottomPx: number;
  readonly titleMaxLines: number;
  readonly badgeReserveWidthPx: number;
  readonly badgeReserveHeightPx: number;
}

export interface ThumbnailTypographyPairing {
  readonly id: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly arabicHeadingFont: string;
  readonly arabicBodyFont: string;
  readonly latinHeadingFont: string;
  readonly latinBodyFont: string;
  readonly headingWeight: 700 | 800 | 900;
  readonly trackingEm: number;
}

export interface ThumbnailPreset {
  readonly id: ThumbnailPresetId;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly platform: "youtube" | "shorts" | "social";
  readonly aspectRatio: AspectRatioPreset;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly defaultTypographyId: string;
  readonly safeZone: ThumbnailSafeZoneTokens;
}

/** Curated Arabic & Latin typography pairings using allowlisted Studio font families. */
export const THUMBNAIL_TYPOGRAPHY_PAIRINGS: readonly ThumbnailTypographyPairing[] = Object.freeze([
  Object.freeze({
    id: "cairo-jakarta",
    nameEn: "Cairo Bold + Plus Jakarta",
    nameAr: "القاهرة العريض + جاكارتا",
    arabicHeadingFont: "Cairo",
    arabicBodyFont: "Noto Sans Arabic",
    latinHeadingFont: "Plus Jakarta Sans",
    latinBodyFont: "Inter",
    headingWeight: 800,
    trackingEm: -0.02,
  }),
  Object.freeze({
    id: "noto-montserrat",
    nameEn: "Noto Arabic + Montserrat",
    nameAr: "نوتو العربي + مونتسيرات",
    arabicHeadingFont: "Noto Sans Arabic",
    arabicBodyFont: "Cairo",
    latinHeadingFont: "Montserrat",
    latinBodyFont: "DM Sans",
    headingWeight: 900,
    trackingEm: -0.015,
  }),
  Object.freeze({
    id: "cairo-grotesk",
    nameEn: "Cairo Tech + Space Grotesk",
    nameAr: "القاهرة التقني + سبيس جروتسك",
    arabicHeadingFont: "Cairo",
    arabicBodyFont: "Cairo",
    latinHeadingFont: "Space Grotesk",
    latinBodyFont: "Inter",
    headingWeight: 700,
    trackingEm: -0.01,
  }),
]);

/** YouTube (1280x720), Shorts (1080x1920), and Square (1080x1080) thumbnail canvas presets. */
export const THUMBNAIL_PRESETS: readonly ThumbnailPreset[] = Object.freeze([
  Object.freeze({
    id: "youtube-landscape",
    nameEn: "YouTube Landscape",
    nameAr: "مصغرة يوتيوب أفقية",
    platform: "youtube",
    aspectRatio: AspectRatioPreset.Landscape16x9,
    widthPx: 1280,
    heightPx: 720,
    defaultTypographyId: "cairo-jakarta",
    safeZone: Object.freeze({
      insetLeftPx: 64,
      insetRightPx: 64,
      insetTopPx: 48,
      insetBottomPx: 72,
      titleMaxLines: 2,
      badgeReserveWidthPx: 140,
      badgeReserveHeightPx: 44,
    }),
  }),
  Object.freeze({
    id: "shorts-vertical",
    nameEn: "Shorts & Reels Vertical",
    nameAr: "مصغرة شورتس وريلز عمودية",
    platform: "shorts",
    aspectRatio: AspectRatioPreset.Vertical9x16,
    widthPx: 1080,
    heightPx: 1920,
    defaultTypographyId: "noto-montserrat",
    safeZone: Object.freeze({
      insetLeftPx: 72,
      insetRightPx: 144,
      insetTopPx: 240,
      insetBottomPx: 360,
      titleMaxLines: 3,
      badgeReserveWidthPx: 144,
      badgeReserveHeightPx: 320,
    }),
  }),
  Object.freeze({
    id: "square-social",
    nameEn: "Square Social Post",
    nameAr: "مصغرة مربعة للمنصات",
    platform: "social",
    aspectRatio: AspectRatioPreset.Square1x1,
    widthPx: 1080,
    heightPx: 1080,
    defaultTypographyId: "cairo-grotesk",
    safeZone: Object.freeze({
      insetLeftPx: 72,
      insetRightPx: 72,
      insetTopPx: 72,
      insetBottomPx: 72,
      titleMaxLines: 2,
      badgeReserveWidthPx: 96,
      badgeReserveHeightPx: 48,
    }),
  }),
]);

const PRESET_BY_ID: Readonly<Record<string, ThumbnailPreset>> = Object.freeze(
  Object.fromEntries(THUMBNAIL_PRESETS.map((preset) => [preset.id, preset])),
);

const PAIRING_BY_ID: Readonly<Record<string, ThumbnailTypographyPairing>> = Object.freeze(
  Object.fromEntries(THUMBNAIL_TYPOGRAPHY_PAIRINGS.map((pairing) => [pairing.id, pairing])),
);

/** Look up a thumbnail canvas preset by id. */
export function getThumbnailPresetById(id: string): ThumbnailPreset | undefined {
  return Object.hasOwn(PRESET_BY_ID, id) ? PRESET_BY_ID[id] : undefined;
}

/** Look up an Arabic/Latin thumbnail typography pairing by id. */
export function getThumbnailTypographyPairingById(
  id: string,
): ThumbnailTypographyPairing | undefined {
  return Object.hasOwn(PAIRING_BY_ID, id) ? PAIRING_BY_ID[id] : undefined;
}
