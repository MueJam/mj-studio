export const RECIPE_IDS = ["founder-explainer", "fast-shorts", "editorial"] as const;
export type RecipeId = (typeof RECIPE_IDS)[number];

export type RecipeArt = "dancer" | "tiger" | "tea" | "arch";

export interface Recipe {
  id: RecipeId;
  name: string;
  summary: string;
  description: string;
  bestFor: string;
  pace: string;
  captionStyle: string;
  accentId: "iris" | "amber" | "sage" | "paper";
  art: RecipeArt;
  artAlt: string;
  plateCaption: string;
}

export const RECIPES: readonly Recipe[] = [
  {
    id: "founder-explainer",
    name: "Founder Explainer",
    summary: "Steady pacing. Clean captions. A video that respects the viewer’s time.",
    description:
      "Made for weekly YouTube videos and product walkthroughs. The cut leaves room to think, and captions sit neatly in the lower third so they never fight the picture.",
    bestFor: "YouTube & talks",
    pace: "Steady",
    captionStyle: "Clean",
    accentId: "iris",
    art: "tiger",
    artAlt:
      "Blue block-print illustration of a tiger curled among oversized flowers and leaves on warm cream paper.",
    plateCaption: "Steady hands, clear story",
  },
  {
    id: "fast-shorts",
    name: "Fast Shorts",
    summary: "Bold captions with the key word lit up. Every pause earns its place.",
    description:
      "Built for Shorts, Reels and TikTok. Captions lead the frame with a bold accent on the key word, and every pause that does not earn its place gets cut.",
    bestFor: "Shorts, Reels & TikTok",
    pace: "Tight",
    captionStyle: "Bold",
    accentId: "amber",
    art: "dancer",
    artAlt:
      "Textured woodcut-style painting of a dancer in flowing green and cream robes against blocks of mustard, brick red and teal.",
    plateCaption: "Make every second count",
  },
  {
    id: "editorial",
    name: "Editorial",
    summary: "Room to breathe, with serif captions like a title card.",
    description:
      "For launch films, documentaries and brand stories. Wider shots, quieter transitions and elegant serif captions that feel considered rather than shouty.",
    bestFor: "Launch films & brand stories",
    pace: "Relaxed",
    captionStyle: "Serif",
    accentId: "paper",
    art: "tea",
    artAlt:
      "Engraved cream-on-oxblood illustration of a hand pouring tea beside a lantern, framed by an ornate arch and Arabic calligraphy.",
    plateCaption: "Let the story breathe",
  },
];

export const RECIPE_BY_ID: Record<RecipeId, Recipe> = Object.fromEntries(
  RECIPES.map((recipe) => [recipe.id, recipe]),
) as Record<RecipeId, Recipe>;

export function isRecipeId(value: string | null | undefined): value is RecipeId {
  return typeof value === "string" && (RECIPE_IDS as readonly string[]).includes(value);
}
