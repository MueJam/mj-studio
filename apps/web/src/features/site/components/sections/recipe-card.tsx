import { ArtPlate, Icon } from "@muejam/ui";
import { ART } from "../../data/art";
import type { Recipe } from "../../data/recipes";
import { cx } from "../../lib/cx";

interface Props {
  recipe: Recipe;
  compact?: boolean;
}

const recipeArtSizes = "(max-width: 760px) 120px, (max-width: 900px) 480px, 30vw";

export default function RecipeCard({ recipe, compact = false }: Props) {
  return (
    <article className={cx(["recipe-card", { "recipe-card--compact": compact }])}>
      <ArtPlate
        src={ART[recipe.art]}
        alt={recipe.artAlt}
        shape={compact ? "rounded" : "arch"}
        caption={recipe.plateCaption}
        index="Recipe"
        sizes={recipeArtSizes}
      />

      <div className="recipe-card__body">
        <div className="recipe-card__chips">
          <span className="badge badge--warm">Pace · {recipe.pace}</span>
          <span className="badge badge--warm">Captions · {recipe.captionStyle}</span>
        </div>
        <h3 className="recipe-card__name">{recipe.name}</h3>
        <p className="recipe-card__summary">{compact ? recipe.summary : recipe.description}</p>
        <p className="recipe-card__best">Best for {recipe.bestFor}</p>
        <a className="btn btn--secondary btn--sm" href="/studio">
          Open Studio
          <Icon name="arrow-right" size={17} data-arrow />
        </a>
      </div>
    </article>
  );
}
