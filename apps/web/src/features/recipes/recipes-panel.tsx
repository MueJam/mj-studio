import type { BrandKit, EditingRecipe } from "@muejam/sdk";
import { useMemo, useState } from "react";
import { createBrandKitClient } from "../brand-kits/brand-kit-client";
import { BrandSwatch } from "../brand-kits/brand-swatch";
import { createRecipeClient } from "./recipe-client";
import { RecipeImportForm } from "./recipe-import-form";

export interface RecipesPanelProps {
  readonly onApplyRecipe: (recipe: EditingRecipe) => Promise<boolean>;
  readonly onApplyBrandKit?: (kit: BrandKit) => Promise<boolean>;
  readonly onAnnounce: (message: string) => void;
}

export function RecipesPanel({ onApplyRecipe, onApplyBrandKit, onAnnounce }: RecipesPanelProps) {
  const client = useMemo(() => createRecipeClient(), []);
  const kitClient = useMemo(() => createBrandKitClient(), []);
  // Start local-first (starter + validated localStorage) so opening the tab never triggers
  // spurious 404 console errors in offline/static Studio sessions; remote sync runs on demand.
  const [recipes, setRecipes] = useState<readonly EditingRecipe[]>(() => client.listLocal());
  const [kits] = useState<readonly BrandKit[]>(() => kitClient.listLocal());
  const [notice, setNotice] = useState<string | null>(null);

  const handleApply = async (recipe: EditingRecipe) => {
    const ok = await onApplyRecipe(recipe);
    const msg = ok ? `Applied recipe "${recipe.name}".` : "Could not apply recipe.";
    setNotice(msg);
    onAnnounce(msg);
  };

  const handleCopyShare = async (slug: string) => {
    const url = `${window.location.origin}/r/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice(`Copied ${url}`);
    } catch {
      setNotice(`Share link: /r/${slug}`);
    }
  };

  return (
    <div className="studio-recipes" data-testid="recipes-panel">
      {notice !== null ? (
        <p className="studio__panel-note" data-testid="recipes-notice">
          {notice}
        </p>
      ) : null}
      <ul className="studio-recipes__list" aria-label="Editing recipes">
        {recipes.map((recipe) => (
          <li
            key={recipe.slug}
            className="studio-recipes__card"
            data-testid={`recipe-card-${recipe.slug}`}
          >
            <strong>{recipe.name}</strong>
            <p className="studio__panel-note">{recipe.description}</p>
            <p className="studio-recipes__meta">
              {recipe.targetAspect} · {recipe.captionStyle.fontFamily}{" "}
              {recipe.captionStyle.fontSizePx}px · {recipe.silence.paddingMs}ms pad
            </p>
            <div className="studio-recipes__actions">
              <button
                type="button"
                className="studio-recipes__btn studio-recipes__btn--primary"
                data-testid={`recipe-apply-${recipe.slug}`}
                onClick={() => void handleApply(recipe)}
              >
                Apply
              </button>
              <button
                type="button"
                className="studio-recipes__btn"
                onClick={() => void handleCopyShare(recipe.slug)}
              >
                Share
              </button>
              <a className="studio-recipes__btn" href={`/r/${encodeURIComponent(recipe.slug)}`}>
                View
              </a>
            </div>
          </li>
        ))}
      </ul>
      <RecipeImportForm
        onSave={async (recipe) => {
          const res = await client.save(recipe);
          if (res.ok) {
            setRecipes(await client.listAvailable());
            setNotice(`Saved recipe "${recipe.name}".`);
          }
          return res;
        }}
      />
      {kits.length > 0 && onApplyBrandKit !== undefined ? (
        <div className="studio-recipes__kits" data-testid="studio-brand-kits-quick">
          {kits.map((kit) => (
            <div key={kit.id} className="studio-recipes__kit-row">
              <span className="studio-recipes__kit-info">
                <BrandSwatch hex={kit.palette.primaryHex} label={kit.name} />
                <span>{kit.name}</span>
              </span>
              <button
                type="button"
                className="studio-recipes__btn"
                data-testid={`brand-kit-apply-${kit.id}`}
                onClick={() =>
                  void onApplyBrandKit(kit).then((ok) => {
                    const msg = ok
                      ? `Applied brand kit "${kit.name}".`
                      : "Could not apply brand kit.";
                    setNotice(msg);
                    onAnnounce(msg);
                  })
                }
              >
                Apply
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <a className="studio-recipes__manage" href="/brand-kits">
        Manage Brand Kits
      </a>
    </div>
  );
}
