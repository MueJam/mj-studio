// Generated from MJw Astro source (pages/recipes.astro).

import { ArtPlate, Icon } from "@muejam/ui";
import BaseLayout from "../components/layout/base-layout";
import FinalCta from "../components/sections/final-cta";
import PageHero from "../components/sections/page-hero";
import RecipeAnatomyCard from "../components/sections/recipe-anatomy-card";
import RecipeCard from "../components/sections/recipe-card";
import RecipesShare from "../components/sections/recipes-share";
import { ART } from "../data/art";
import { RECIPES } from "../data/recipes";
import { recipeJsonLd } from "../routes-jsonld";

const heroArtSizes = "(max-width: 900px) 248px, 27rem";

export default function Recipes() {
  return (
    <BaseLayout
      title="Editing Recipes — save your look, apply it in one click | Muejam Studio"
      description="Recipes bundle pacing, caption style, accent and safe-zone rules so every upload feels like yours. Try three launch recipes in the live CutRoom demo."
      path="/recipes"
      ogImage="/og/recipes.png"
      jsonLd={[recipeJsonLd]}
    >
      <PageHero
        title="Save the way you cut."
        accent="Apply it in one click."
        lede="A Recipe is your editing taste, written down: pacing, caption style, accent, audio ducking and safe-zone rules. Save it once, then apply it to every upload without rebuilding the look from scratch."
        actions={
          <>
            <a className="btn btn--primary btn--lg" href="/?recipe=founder-explainer#demo">
              Try a recipe in the demo
              <Icon name="arrow-right" size={19} />
            </a>
            <a className="btn btn--secondary btn--lg" href="/early-access">
              Get early access
              <Icon name="arrow-right" size={19} />
            </a>
          </>
        }
        note={<p>Three launch recipes · No signup to try · Nothing uploads</p>}
        aside={
          <div className="recipes-hero__art">
            <ArtPlate
              src={ART.dancer}
              alt="Textured woodcut-style painting of a dancer in flowing green and cream robes against blocks of mustard, brick red and teal."
              shape="arch"
              index="Recipe 02"
              caption="Fast Shorts · saved look"
              sizes={heroArtSizes}
              priority
            />
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: visual example chips group, not a form field */}
            <div className="recipes-hero__chips" aria-label="Example recipe settings">
              <span className="badge badge--iris">Pace · Tight</span>
              <span className="badge badge--warm">Captions · Bold</span>
              <span className="badge badge--warm">Accent · Amber</span>
            </div>
          </div>
        }
      />

      <section className="section section--ruled recipes-list" aria-labelledby="recipes-list-title">
        <div className="container">
          <div className="section-head" data-reveal>
            <h2 id="recipes-list-title">Three ways to tell the same story.</h2>
            <p className="lede">
              Start with one of ours, then make it yours. Every recipe is a starting point — not a
              locked template. Change the pace, the captions or the accent at any time.
            </p>
          </div>

          <div className="recipes-list__grid">
            {RECIPES.map((recipe) => (
              <div key={recipe.id}>
                <RecipeCard recipe={recipe} />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section recipe-anatomy" aria-labelledby="recipe-anatomy-title">
        <div className="container recipe-anatomy__grid">
          <div className="recipe-anatomy__copy" data-reveal>
            <h2 id="recipe-anatomy-title">The details that make it yours.</h2>
            <p className="lede">
              A Recipe is more than a caption font. It carries the small decisions you make on every
              edit, so the next video starts from your taste instead of a blank timeline.
            </p>

            <ul className="recipe-anatomy__list">
              <li>
                <span className="recipe-anatomy__icon" aria-hidden="true">
                  <Icon name="cut" size={19} />
                </span>
                <span>
                  <strong>Pacing rules.</strong> How aggressively pauses are trimmed, and how much
                  room a sentence gets to land.
                </span>
              </li>
              <li>
                <span className="recipe-anatomy__icon" aria-hidden="true">
                  <Icon name="captions" size={19} />
                </span>
                <span>
                  <strong>Caption behaviour.</strong> Typeface, weight, highlight word, line count
                  and where captions sit in the safe zone.
                </span>
              </li>
              <li>
                <span className="recipe-anatomy__icon" aria-hidden="true">
                  <Icon name="spark" size={19} />
                </span>
                <span>
                  <strong>Accent and audio.</strong> The colour that carries emphasis, plus music
                  ducking and level targets.
                </span>
              </li>
            </ul>

            <a className="arrow-link arrow-link--iris" href="/early-access">
              <span>Join early access to save your own</span>
              <Icon name="arrow-right" size={18} />
            </a>
          </div>

          <RecipeAnatomyCard />
        </div>
      </section>

      <RecipesShare />
      <FinalCta />
    </BaseLayout>
  );
}
