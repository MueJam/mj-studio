import type { StudioAspectId } from "../viewport/types";

export const STUDIO_PREVIEW_QUALITIES = ["720p", "1080p", "4k"] as const;
export type StudioPreviewQuality = (typeof STUDIO_PREVIEW_QUALITIES)[number];

export interface StagePixelSize {
  readonly widthPx: number;
  readonly heightPx: number;
}

const ASPECT_RATIOS: Readonly<Record<StudioAspectId, readonly [number, number]>> = {
  "16:9": [16, 9],
  "9:16": [9, 16],
  "1:1": [1, 1],
  "4:5": [4, 5],
};

const SHORT_SIDES_PX: Readonly<Record<StudioPreviewQuality, number>> = {
  "720p": 720,
  "1080p": 1080,
  "4k": 2160,
};

/** Resolve an even-dimension backing store for the active format and preview quality. */
export function resolvePreviewDimensions(
  aspectId: StudioAspectId,
  quality: StudioPreviewQuality,
): StagePixelSize {
  const [ratioWidth, ratioHeight] = ASPECT_RATIOS[aspectId];
  const shortSidePx = SHORT_SIDES_PX[quality];
  const landscape = ratioWidth >= ratioHeight;
  const rawWidthPx = landscape ? (shortSidePx * ratioWidth) / ratioHeight : shortSidePx;
  const rawHeightPx = landscape ? shortSidePx : (shortSidePx * ratioHeight) / ratioWidth;
  return {
    widthPx: Math.max(2, Math.round(rawWidthPx / 2) * 2),
    heightPx: Math.max(2, Math.round(rawHeightPx / 2) * 2),
  };
}
