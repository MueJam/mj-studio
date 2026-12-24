import { type EditingRecipe, MAX_RECIPE_PAYLOAD_BYTES, validateEditingRecipe } from "@muejam/sdk";
import { useState } from "react";

export interface RecipeImportFormProps {
  readonly onSave: (
    recipe: EditingRecipe,
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }>;
}

export function RecipeImportForm({ onSave }: RecipeImportFormProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (new TextEncoder().encode(text).byteLength > MAX_RECIPE_PAYLOAD_BYTES) {
      setError(`Recipe payload exceeds ${MAX_RECIPE_PAYLOAD_BYTES} bytes.`);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError("Recipe must be valid JSON.");
      return;
    }
    const check = validateEditingRecipe(parsed as EditingRecipe);
    if (!check.ok) {
      setError(check.errors[0] ?? "Recipe failed validation.");
      return;
    }
    const saved = await onSave(parsed as EditingRecipe);
    if (!saved.ok) {
      setError(saved.error);
      return;
    }
    setText("");
  }

  return (
    <form className="studio-recipes__import" onSubmit={(e) => void handleSubmit(e)}>
      <textarea
        rows={3}
        placeholder="Paste declarative recipe JSON (<= 32 KiB)…"
        aria-label="Recipe JSON"
        value={text}
        data-testid="recipe-import-json"
        onChange={(e) => setText(e.target.value)}
      />
      {error !== null ? (
        <p className="studio__panel-note" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="studio-recipes__manage" data-testid="recipe-import-submit">
        Validate &amp; Save Recipe
      </button>
    </form>
  );
}
