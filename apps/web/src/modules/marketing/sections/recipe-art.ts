import type { StarterRecipeMeta } from "../../../content/shared/catalog";
import { ART_MANIFEST, type ArtAssetEntry } from "../art";

const RECIPE_ART_MAP: Readonly<Record<StarterRecipeMeta["art"], ArtAssetEntry>> = {
  tiger: ART_MANIFEST.plateTiger,
  dancer: ART_MANIFEST.plateDancer,
  // Catalog metadata uses "tea" for the editorial starter recipe; T-058 ships plateRooftop.
  tea: ART_MANIFEST.plateRooftop,
};

export function getRecipeArtAsset(art: StarterRecipeMeta["art"]): ArtAssetEntry {
  return RECIPE_ART_MAP[art];
}
