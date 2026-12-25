import type { ArtAssetEntry } from "../art/art-picture";
import { ART_MANIFEST } from "../art/manifest";
import { FILM_CHAPTERS, type FilmChapterId } from "./hero-film-model";

export const FILM_ASSETS: Readonly<Record<FilmChapterId, ArtAssetEntry>> = Object.freeze({
  local: ART_MANIFEST.plateTiger,
  edit: ART_MANIFEST.illustrationEdit,
  recipes: ART_MANIFEST.plateRooftop,
  preview: ART_MANIFEST.plateDancer,
});

/** Reports poster + first-frame AVIF byte weight (768px desktop derivative). */
export function firstFrameBudgetBytes(): number {
  const firstId = FILM_CHAPTERS[0]?.id ?? "local";
  const firstAsset = FILM_ASSETS[firstId];
  const desktopAvif = firstAsset.avif.find((d) => d.width === 768) ?? firstAsset.avif[0];
  return desktopAvif?.bytes ?? 0;
}
