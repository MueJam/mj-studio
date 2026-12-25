import Link from "next/link";
import { STARTER_RECIPES_META } from "../../../content/shared/catalog";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { ArtPicture } from "../art";
import { getRecipeArtAsset } from "./recipe-art";

export interface RecipesBandProps {
  readonly locale: Locale;
}

export function RecipesBand({ locale }: RecipesBandProps) {
  const dict = getDictionary(locale);

  return (
    <section aria-labelledby="recipes-band-heading" className="border-b-2 border-border bg-paper">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="flex flex-wrap items-end justify-between gap-6 border-b-2 border-border pb-6">
          <div className="flex flex-col gap-2">
            <h2 id="recipes-band-heading" className="m-0 text-h2 font-bold text-ink">
              {dict.home.recipesHeading}
            </h2>
            <p className="m-0 max-w-2xl text-lead text-ink">{dict.home.recipesLead}</p>
          </div>
          <Link
            href={localizePath(locale, "/recipes")}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-5 text-small font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-paper motion-reduce:transition-none"
          >
            {dict.home.viewAllRecipes}
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          {dict.recipes.items.map((recipe, index) => {
            const meta = STARTER_RECIPES_META.find((item) => item.id === recipe.id);
            const artAsset = getRecipeArtAsset(meta?.art ?? "tiger");
            const spanClass =
              index === 0 ? "md:col-span-5" : index === 1 ? "md:col-span-4" : "md:col-span-3";
            return (
              <article
                key={recipe.id}
                className={`flex flex-col gap-4 border-b-2 border-border pb-6 md:border-b-0 md:pb-0 ${spanClass}`}
              >
                <Link
                  href={localizePath(locale, `/r/${recipe.id}`)}
                  className="mj-focus-ring group flex flex-col gap-4"
                >
                  <div className="aspect-[4/5] w-full overflow-hidden border-2 border-border bg-paper-deep">
                    <ArtPicture
                      asset={artAsset}
                      locale={locale}
                      sizes="(min-width: 768px) 33vw, 100vw"
                      className="h-full w-full"
                      imgClassName="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <h3 className="m-0 text-h3 font-bold text-ink underline-offset-4 group-hover:text-iris group-hover:underline">
                      {recipe.name}
                    </h3>
                    <p className="m-0 text-small leading-relaxed text-ink">{recipe.summary}</p>
                    <p className="m-0 text-small font-semibold text-cairo-blue ltr:uppercase ltr:tracking-wide rtl:tracking-normal">
                      {recipe.pace} · {recipe.captionStyle}
                    </p>
                  </div>
                </Link>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
