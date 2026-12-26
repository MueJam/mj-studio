"use client";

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
        <span className={`${styles.mediaPill} ${styles.mediaPillInfo}`}>
          {copy.cloud.localBadge}
        </span>
      </div>
      <p className={styles.panelNote}>{copy.panels.recipesHint}</p>
      <div className="flex flex-col gap-2">
        {recipes.map((recipe) => (
          <div key={recipe.id} className={styles.recipeItem}>
            <span className="text-small font-semibold text-ink">{recipe.label}</span>
            <span className={styles.mediaPill}>{copy.panels.recipesApply}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
