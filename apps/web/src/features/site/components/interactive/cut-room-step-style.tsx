import type { RefObject } from "react";
import type { AccentId } from "../../data/demo";
import { DEMO_ACCENTS, DEMO_COPY } from "../../data/demo";
import { RECIPES, type RecipeId } from "../../data/recipes";
import type { DemoState } from "../../lib/demo-machine";
import { PanelHead } from "./cut-room-panel-parts";
import { ArrowIcon } from "./demo-icons";

interface Props {
  readonly state: DemoState;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onStepChange: (step: number) => void;
  readonly onRecipe: (id: RecipeId) => void;
  readonly onAccent: (id: AccentId) => void;
}

export default function CutRoomStyleStep({
  state,
  headingRef,
  onStepChange,
  onRecipe,
  onAccent,
}: Props) {
  const copy = DEMO_COPY;
  const stepWithFocus = (next: number) => onStepChange(next);
  return (
    <>
      <PanelHead title={copy.style.title} headingRef={headingRef} />
      <p className="cutroom__panel-text">{copy.style.body}</p>

      <fieldset className="cutroom__fieldset">
        <legend className="cutroom__legend-label">{copy.style.recipesLabel}</legend>
        <div className="cutroom__recipe-options">
          {RECIPES.map((recipe, index) => (
            <label key={recipe.id} className="cutroom__recipe-option">
              <input
                type="radio"
                name="cutroom-recipe"
                value={recipe.id}
                checked={state.recipeId === recipe.id}
                onChange={() => onRecipe(recipe.id)}
              />
              <span className="cutroom__recipe-body">
                <span className="cutroom__recipe-index" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="cutroom__recipe-text">
                  <span className="cutroom__recipe-name">{recipe.name}</span>
                  <span className="cutroom__recipe-meta">
                    {recipe.pace} · {recipe.captionStyle}
                  </span>
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="cutroom__fieldset">
        <legend className="cutroom__legend-label">{copy.style.accentLabel}</legend>
        <div className="cutroom__accent-options">
          {DEMO_ACCENTS.map((accent) => (
            <label key={accent.id} className="cutroom__accent-option">
              <input
                type="radio"
                name="cutroom-accent"
                value={accent.id}
                checked={state.accentId === accent.id}
                onChange={() => onAccent(accent.id)}
              />
              <span className="cutroom__accent-swatch" data-accent={accent.id} aria-hidden="true" />
              <span>{accent.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="cutroom__actions">
        <button type="button" className="btn btn--primary" onClick={() => stepWithFocus(2)}>
          {copy.style.nextCta}
          <ArrowIcon />
        </button>
        <button type="button" className="cutroom__text-btn" onClick={() => stepWithFocus(0)}>
          {copy.style.backCta}
        </button>
      </div>
    </>
  );
}
