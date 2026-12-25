import Link from "next/link";
import { STARTER_RECIPES_META, type StarterRecipeId } from "../../../content/shared/catalog";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { buildRecipeDetailJsonLd } from "../../../lib/seo";
import { ArtPicture } from "../art";
import { JsonLdScript } from "../sections/json-ld-script";
import { getRecipeArtAsset } from "../sections/recipe-art";

export interface RecipeDetailPageViewProps {
  readonly locale: Locale;
  readonly recipeId: StarterRecipeId;
}

export function RecipeDetailPageView({ locale, recipeId }: RecipeDetailPageViewProps) {
  const dict = getDictionary(locale);
  const recipe = dict.recipes.items.find((item) => item.id === recipeId);
  const meta = STARTER_RECIPES_META.find((item) => item.id === recipeId);
  if (recipe === undefined || meta === undefined) return null;
  const artAsset = getRecipeArtAsset(meta.art);

  return (
    <>
      <JsonLdScript data={buildRecipeDetailJsonLd(locale, recipeId)} />

      <section className="border-b-2 border-border bg-paper">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-start gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
          <div className="flex flex-col items-start gap-6 lg:col-span-7">
            <Link
              href={localizePath(locale, "/recipes")}
              className="mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-ink underline decoration-2 underline-offset-4 hover:text-iris"
            >
              {dict.recipes.backToRecipes}
            </Link>
            <h1 className="m-0 text-h1 font-bold text-ink">{recipe.name}</h1>
            <p className="m-0 max-w-2xl text-lead leading-relaxed text-ink">{recipe.description}</p>
            <dl className="m-0 grid w-full max-w-xl grid-cols-1 gap-4 border-y-2 border-border py-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <dt className="text-small font-semibold text-cairo-blue ltr:uppercase ltr:tracking-wide rtl:tracking-normal">
                  {dict.recipes.bestForLabel}
                </dt>
                <dd className="m-0 text-small font-semibold text-ink">{recipe.bestFor}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-small font-semibold text-cairo-blue ltr:uppercase ltr:tracking-wide rtl:tracking-normal">
                  {dict.recipes.paceLabel}
                </dt>
                <dd className="m-0 text-small font-semibold text-ink">{recipe.pace}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-small font-semibold text-cairo-blue ltr:uppercase ltr:tracking-wide rtl:tracking-normal">
                  {dict.recipes.captionStyleLabel}
                </dt>
                <dd className="m-0 text-small font-semibold text-ink">{recipe.captionStyle}</dd>
              </div>
            </dl>
            <a
              href={localizePath(locale, `/studio?recipe=${recipe.id}`)}
              className="mj-focus-ring inline-flex min-h-12 items-center border-2 border-border bg-iris px-6 text-base font-semibold text-on-iris hover:bg-iris-pressed"
            >
              {dict.recipes.openInStudioLabel}
            </a>
          </div>

          <figure className="m-0 flex flex-col gap-2 lg:col-span-5">
            <div className="overflow-hidden border-2 border-border bg-paper-deep">
              <ArtPicture
                asset={artAsset}
                locale={locale}
                priority
                sizes="(min-width: 1024px) 40vw, 100vw"
              />
            </div>
            <figcaption className="text-small font-medium text-ink">
              {recipe.plateCaption}
            </figcaption>
          </figure>
        </div>
      </section>

      <section aria-labelledby="recipe-steps-heading" className="bg-paper-raised">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-16 sm:px-6 lg:px-8">
          <h2 id="recipe-steps-heading" className="m-0 text-h2 font-bold text-ink">
            {dict.recipes.stepsHeading}
          </h2>
          <ol className="m-0 flex list-decimal flex-col gap-4 ps-6 text-body leading-relaxed text-ink">
            {recipe.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}
