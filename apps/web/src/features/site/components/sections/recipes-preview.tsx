// Generated from MJw Astro source (components/sections/RecipesPreview.astro).

import { Icon } from "@muejam/ui";
import { RECIPES } from "../../data/recipes";
import RecipeCard from "./recipe-card";

export default function RecipesPreview() {
  return (
    <section className="section recipes-preview" aria-labelledby="recipes-title">
      <div className="container">
        <div className="recipes-preview__head" data-reveal>
          <div className="section-head">
            <h2 id="recipes-title">Steal your own process.</h2>
            <p className="lede">
              Save the way you like to cut, then apply it to every upload. Three launch recipes from
              the Muejam studio are ready to try in the demo above.
            </p>
          </div>
          <a className="arrow-link arrow-link--iris" href="/recipes">
            <span>Browse all recipes</span>
            <Icon name="arrow-right" size={18} />
          </a>
        </div>

        <div className="recipes-preview__grid">
          {RECIPES.map((recipe) => (
            <div key={recipe.id}>
              <RecipeCard recipe={recipe} compact />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
