import {
  AspectRatioPreset,
  type EditingRecipe,
  FitMode,
  RECIPE_SLUG_REGEX,
  SCHEMA_VERSION,
  validateEditingRecipe,
} from "@muejam/sdk";

export const LOCAL_RECIPES_STORAGE_KEY = "muejam.recipes.v1";
const MAX_LOCAL_RECIPES = 24;

export const STARTER_RECIPES: readonly EditingRecipe[] = [
  {
    schemaVersion: SCHEMA_VERSION,
    slug: "podcast-clean",
    name: "Podcast Clean",
    description: "Crisp Inter captions, gentle music ducking, and 80 ms breath padding.",
    isPublic: true,
    targetAspect: AspectRatioPreset.Landscape16x9,
    defaultFitMode: FitMode.Contain,
    captionStyle: {
      fontFamily: "Inter",
      fontSizePx: 42,
      colorHex: "#FFFFFF",
      strokeColorHex: "#111111",
      strokeWidthPx: 2.5,
      positionYNorm: 0.85,
      maxCharsPerLine: 36,
      animationPreset: "fade",
    },
    ducking: {
      enabled: true,
      thresholdDb: -24,
      ratio: 4,
      kneeWidthDb: 6,
      attackMs: 15,
      releaseMs: 250,
      lookaheadMs: 80,
    },
    silence: { enabled: true, thresholdDb: -40, minSilenceDurationMs: 350, paddingMs: 80 },
  },
  {
    schemaVersion: SCHEMA_VERSION,
    slug: "short-form-punchy",
    name: "Short-Form Punchy",
    description: "Vertical 9:16 pop captions with tighter 50 ms silence cuts.",
    isPublic: true,
    targetAspect: AspectRatioPreset.Vertical9x16,
    defaultFitMode: FitMode.Cover,
    captionStyle: {
      fontFamily: "Space Grotesk",
      fontSizePx: 56,
      colorHex: "#FFFFFF",
      strokeColorHex: "#000000",
      strokeWidthPx: 4,
      highlightColorHex: "#4300DB",
      positionYNorm: 0.72,
      maxCharsPerLine: 18,
      animationPreset: "pop",
    },
    ducking: {
      enabled: true,
      thresholdDb: -20,
      ratio: 6,
      kneeWidthDb: 4,
      attackMs: 10,
      releaseMs: 180,
      lookaheadMs: 60,
    },
    silence: { enabled: true, thresholdDb: -38, minSilenceDurationMs: 250, paddingMs: 50 },
  },
  {
    schemaVersion: SCHEMA_VERSION,
    slug: "cairo-bilingual",
    name: "Cairo Bilingual",
    description: "Clean Arabic/Latin Cairo captions with balanced 100 ms pauses.",
    isPublic: true,
    targetAspect: AspectRatioPreset.Square1x1,
    defaultFitMode: FitMode.Contain,
    captionStyle: {
      fontFamily: "Cairo",
      fontSizePx: 48,
      colorHex: "#F6F0E6",
      strokeColorHex: "#171411",
      strokeWidthPx: 3,
      backgroundHex: "#171411CC",
      positionYNorm: 0.8,
      maxCharsPerLine: 26,
      animationPreset: "karaoke",
    },
    ducking: {
      enabled: true,
      thresholdDb: -22,
      ratio: 5,
      kneeWidthDb: 6,
      attackMs: 15,
      releaseMs: 220,
      lookaheadMs: 80,
    },
    silence: { enabled: true, thresholdDb: -42, minSilenceDurationMs: 400, paddingMs: 100 },
  },
];

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function readLocalRecipes(storage?: StorageLike): readonly EditingRecipe[] {
  const target = storage ?? (typeof localStorage === "undefined" ? undefined : localStorage);
  if (target === undefined) return [];
  try {
    const parsed: unknown = JSON.parse(target.getItem(LOCAL_RECIPES_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_LOCAL_RECIPES)
      .filter(
        (entry): entry is EditingRecipe =>
          entry !== null &&
          typeof entry === "object" &&
          validateEditingRecipe(entry as EditingRecipe).ok,
      );
  } catch {
    return [];
  }
}

export function writeLocalRecipes(recipes: readonly EditingRecipe[], storage?: StorageLike): void {
  const target = storage ?? (typeof localStorage === "undefined" ? undefined : localStorage);
  if (target === undefined) return;
  const valid = recipes.filter((r) => validateEditingRecipe(r).ok).slice(0, MAX_LOCAL_RECIPES);
  try {
    target.setItem(LOCAL_RECIPES_STORAGE_KEY, JSON.stringify(valid));
  } catch {
    // Ignore quota errors.
  }
}

function unwrapRecipePayload(raw: unknown): EditingRecipe | null {
  if (raw === null || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const candidate = obj.presetJson ?? obj.preset_json ?? obj;
  if (candidate === null || typeof candidate !== "object") return null;
  return validateEditingRecipe(candidate as EditingRecipe).ok ? (candidate as EditingRecipe) : null;
}

function mergeBySlug(groups: readonly (readonly EditingRecipe[])[]): readonly EditingRecipe[] {
  const bySlug = new Map<string, EditingRecipe>();
  for (const group of groups) {
    for (const r of group) bySlug.set(r.slug, r);
  }
  return Array.from(bySlug.values());
}

export interface RecipeClientOptions {
  readonly fetchImpl?: typeof fetch;
  readonly storage?: StorageLike;
}

export function createRecipeClient(options: RecipeClientOptions = {}) {
  const fetchFn = options.fetchImpl ?? fetch;

  async function fetchRemotePublic(slug: string): Promise<EditingRecipe | null> {
    try {
      const res = await fetchFn(`/api/recipes/${encodeURIComponent(slug)}`, {
        credentials: "include",
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { recipe?: unknown };
      return unwrapRecipePayload(json.recipe ?? json);
    } catch {
      return null;
    }
  }

  async function getPublicBySlug(slug: string): Promise<EditingRecipe | null> {
    if (!RECIPE_SLUG_REGEX.test(slug)) return null;
    const remote = await fetchRemotePublic(slug);
    if (remote !== null) return remote;
    return (
      mergeBySlug([STARTER_RECIPES, readLocalRecipes(options.storage)]).find(
        (r) => r.slug === slug,
      ) ?? null
    );
  }

  function listLocal(): readonly EditingRecipe[] {
    return mergeBySlug([STARTER_RECIPES, readLocalRecipes(options.storage)]);
  }

  async function listAvailable(): Promise<readonly EditingRecipe[]> {
    const local = readLocalRecipes(options.storage);
    try {
      const res = await fetchFn("/api/recipes", { credentials: "include" });
      if (res.ok) {
        const json = (await res.json()) as { recipes?: unknown[] };
        const remote = (json.recipes ?? [])
          .map(unwrapRecipePayload)
          .filter((r): r is EditingRecipe => r !== null);
        return mergeBySlug([STARTER_RECIPES, local, remote]);
      }
    } catch {
      // Offline / signed-out fallback.
    }
    return mergeBySlug([STARTER_RECIPES, local]);
  }

  async function save(
    recipe: EditingRecipe,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> {
    const check = validateEditingRecipe(recipe);
    if (!check.ok) return { ok: false, error: check.errors[0] ?? "Invalid recipe." };
    try {
      const res = await fetchFn("/api/recipes", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: recipe.slug,
          name: recipe.name,
          description: recipe.description,
          presetJson: recipe,
          isPublic: recipe.isPublic,
        }),
      });
      if (res.ok) return { ok: true };
      if (res.status !== 401 && res.status !== 404 && res.status !== 503) {
        return { ok: false, error: `Could not save recipe (HTTP ${res.status}).` };
      }
    } catch {
      // Save locally.
    }
    const next = [
      recipe,
      ...readLocalRecipes(options.storage).filter((r) => r.slug !== recipe.slug),
    ];
    writeLocalRecipes(next, options.storage);
    return { ok: true };
  }

  async function tryRemoteFork(slug: string, newSlug: string): Promise<boolean> {
    try {
      const res = await fetchFn(`/api/recipes/${encodeURIComponent(slug)}/fork`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newSlug }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function fork(
    slug: string,
    newSlug: string,
  ): Promise<
    { readonly ok: true; readonly slug: string } | { readonly ok: false; readonly error: string }
  > {
    if (!RECIPE_SLUG_REGEX.test(slug) || !RECIPE_SLUG_REGEX.test(newSlug)) {
      return { ok: false, error: "Invalid recipe slug." };
    }
    if (await tryRemoteFork(slug, newSlug)) return { ok: true, slug: newSlug };
    const src = await getPublicBySlug(slug);
    if (src === null) return { ok: false, error: "Recipe not found." };
    const saved = await save({
      ...src,
      slug: newSlug,
      isPublic: false,
      name: `${src.name} (Copy)`,
    });
    return saved.ok ? { ok: true, slug: newSlug } : saved;
  }

  return { getPublicBySlug, listLocal, listAvailable, save, fork };
}
