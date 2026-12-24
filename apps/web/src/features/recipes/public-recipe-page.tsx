import { type EditingRecipe, RECIPE_SLUG_REGEX } from "@muejam/sdk";
import { useEffect, useMemo, useState } from "react";
import { hardNavigate } from "../../routes/hard-navigation";
import { createRecipeClient } from "./recipe-client";

export function PublicRecipePage({ slug }: { readonly slug: string }) {
  const client = useMemo(() => createRecipeClient(), []);
  const [recipe, setRecipe] = useState<EditingRecipe | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!RECIPE_SLUG_REGEX.test(slug)) {
      setLoading(false);
      return;
    }
    void client.getPublicBySlug(slug).then((loaded) => {
      if (active) {
        setRecipe(loaded);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [client, slug]);

  async function handleFork() {
    const suffix = `-copy-${Date.now().toString(36).slice(-4)}`;
    const base = slug.slice(0, Math.max(1, 62 - suffix.length)).replace(/-+$/, "");
    const newSlug = `${base}${suffix}`;
    const res = await client.fork(slug, newSlug);
    setStatus(res.ok ? `Forked as ${res.slug}.` : res.error);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/r/${slug}`);
      setStatus("Share link copied.");
    } catch {
      setStatus(`Share URL: /r/${slug}`);
    }
  }

  if (loading)
    return (
      <section className="mjs-app__card">
        <p>Loading recipe…</p>
      </section>
    );
  if (recipe === null) {
    return (
      <section className="mjs-app__card">
        <h1>Recipe not found</h1>
        <p className="mjs-app__muted">
          The recipe slug &ldquo;{slug}&rdquo; is invalid or unavailable.
        </p>
      </section>
    );
  }
  return (
    <section className="mjs-app__card" data-testid="public-recipe-page">
      <h1>{recipe.name}</h1>
      <p className="mjs-app__muted">{recipe.description}</p>
      <p className="mjs-app__muted">
        {recipe.targetAspect} · {recipe.defaultFitMode} · {recipe.captionStyle.fontFamily}{" "}
        {recipe.captionStyle.fontSizePx}px · Ducking {recipe.ducking.thresholdDb} dB · Silence pad{" "}
        {recipe.silence.paddingMs} ms
      </p>
      {status !== null ? <p className="mjs-app__notice">{status}</p> : null}
      <div className="mjs-app__row">
        <button
          type="button"
          className="btn btn--primary"
          data-testid="public-recipe-apply"
          onClick={() => hardNavigate(`/studio?recipe=${encodeURIComponent(slug)}`)}
        >
          Apply in Studio
        </button>
        <button type="button" className="btn btn--secondary" onClick={() => void handleFork()}>
          Fork Recipe
        </button>
        <button type="button" className="btn btn--secondary" onClick={() => void handleCopy()}>
          Copy Link
        </button>
      </div>
      <pre className="studio-recipes__json">{JSON.stringify(recipe, null, 2)}</pre>
    </section>
  );
}
