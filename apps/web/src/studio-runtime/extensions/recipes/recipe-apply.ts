import {
  type EditingRecipe,
  MAX_SILENCE_PADDING_MS,
  MIN_SILENCE_PADDING_MS,
  type RecipeCaptionStyle,
  validateEditingRecipe,
} from "@muejam/sdk";
import type { ReplaceTrackUpdate } from "../../timeline/kernel-types";
import type { TimelineViewModel } from "../../timeline/types";
import type { AudioDuckingConfig } from "../inspector/ducking-config";

export type RecipeApplyResult =
  | {
      readonly ok: true;
      readonly duckingPatch: Partial<AudioDuckingConfig>;
      readonly silenceParams: {
        readonly enabled: boolean;
        readonly thresholdDb: number;
        readonly minSilenceDurationMs: number;
        readonly paddingMs: number;
      };
      readonly captionStyle: RecipeCaptionStyle;
      readonly updates: readonly ReplaceTrackUpdate[];
    }
  | { readonly ok: false; readonly error: string };

/** Maps a validated `EditingRecipe` onto ducking, silence, and caption track updates. */
export function applyRecipeToProject(
  model: TimelineViewModel,
  recipe: EditingRecipe,
): RecipeApplyResult {
  const valid = validateEditingRecipe(recipe);
  if (!valid.ok) {
    return { ok: false, error: valid.errors[0] ?? "Recipe failed validation." };
  }
  const updates: ReplaceTrackUpdate[] = [];
  for (const track of model.tracks) {
    if (track.kind !== "caption" || track.locked === true || track.items.length === 0) continue;
    updates.push({
      trackId: track.trackId,
      trackKind: track.kind,
      items: track.items.map((item) =>
        item.kind === "clip"
          ? {
              ...item,
              captionFontFamily: recipe.captionStyle.fontFamily,
              captionFontSizePx: recipe.captionStyle.fontSizePx,
            }
          : item,
      ),
    });
  }
  return {
    ok: true,
    duckingPatch: {
      enabled: recipe.ducking.enabled,
      thresholdDb: recipe.ducking.thresholdDb,
      ratio: recipe.ducking.ratio,
      attackMs: recipe.ducking.attackMs,
      releaseMs: recipe.ducking.releaseMs,
      lookaheadMs: recipe.ducking.lookaheadMs,
    },
    silenceParams: {
      enabled: recipe.silence.enabled,
      thresholdDb: recipe.silence.thresholdDb,
      minSilenceDurationMs: recipe.silence.minSilenceDurationMs,
      paddingMs: Math.min(
        MAX_SILENCE_PADDING_MS,
        Math.max(MIN_SILENCE_PADDING_MS, recipe.silence.paddingMs),
      ),
    },
    captionStyle: recipe.captionStyle,
    updates,
  };
}
