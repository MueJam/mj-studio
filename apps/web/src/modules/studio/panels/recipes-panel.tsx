"use client";

import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Notice } from "../../../components/ui/notice";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "../chrome/copy";

export interface RecipesPanelProps {
  readonly onAnnounce: (message: string) => void;
}

export default function RecipesPanel(_props: RecipesPanelProps) {
  const copy = useStudioCopy();
  const recipes = [
    { id: "founder-explainer", label: copy.panels.recipeFounder },
    { id: "fast-shorts", label: copy.panels.recipeShorts },
    { id: "editorial", label: copy.panels.recipeEditorial },
  ] as const;

  return (
    <section
      className={styles.panelCard}
      aria-label={copy.panels.recipesTitle}
      data-testid="studio-recipes-panel"
    >
      <div className={styles.fieldRow}>
        <strong className="text-small font-semibold text-ink">{copy.panels.recipesTitle}</strong>
        <Badge tone="info">{copy.cloud.localBadge}</Badge>
      </div>
      <Notice tone="info">{copy.panels.recipesHint}</Notice>
      <div className="flex flex-col gap-2">
        {recipes.map((recipe) => (
          <div key={recipe.id} className={styles.fieldRow}>
            <span className="text-label font-semibold text-ink">{recipe.label}</span>
            <Button type="button" variant="secondary" disabled>
              {copy.panels.recipesApply}
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
