import Link from "next/link";
import { STARTER_RECIPES_META } from "../../../content/shared/catalog";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { buildRecipesListJsonLd } from "../../../lib/seo";
import { ArtPicture } from "../art";
import { JsonLdScript } from "../sections/json-ld-script";
import { PageIntro } from "../sections/page-intro";
import { getRecipeArtAsset } from "../sections/recipe-art";

export interface RecipesPageViewProps {
  readonly locale: Locale;
}

const VIEW_RECIPE_LABEL: Readonly<Record<Locale, string>> = {
  en: "View recipe",
  ar: "اعرض الوصفة",
};

export function RecipesPageView({ locale }: RecipesPageViewProps) {
  const dict = getDictionary(locale);

  return (
    <>
      <JsonLdScript data={buildRecipesListJsonLd(locale)} />
      <PageIntro locale={locale} heading={dict.recipes.heading} lead={dict.recipes.lead} />

      <section className="bg-paper-raised">
        <div className="mx-auto flex w-full max-w-7xl flex-col border-t-2 border-border px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
          {dict.recipes.items.map((recipe) => {
            const meta = STARTER_RECIPES_META.find((item) => item.id === recipe.id);
            const artAsset = getRecipeArtAsset(meta?.art ?? "tiger");
            return (
              <article
                key={recipe.id}
                className="grid grid-cols-1 gap-8 border-b-2 border-border py-10 lg:grid-cols-12 lg:items-center"
              >
                <div className="lg:col-span-4">
                  <Link
                    href={localizePath(locale, `/r/${recipe.id}`)}
                    aria-hidden="true"
                    tabIndex={-1}
                    className="block overflow-hidden border-2 border-border bg-paper-deep"
                  >
                    <ArtPicture
                      asset={artAsset}
                      locale={locale}
                      decorative
                      sizes="(min-width: 1024px) 30vw, 100vw"
                      className="aspect-[4/5] w-full"
                      imgClassName="h-full w-full object-cover"
                    />
                  </Link>
                </div>

                <div className="flex flex-col items-start gap-4 lg:col-span-8">
                  <h2 className="m-0 text-h2 font-bold text-ink">{recipe.name}</h2>
                  <p className="m-0 max-w-2xl text-lead leading-relaxed text-ink">
                    {recipe.description}
                  </p>
                  <dl className="m-0 grid w-full max-w-xl grid-cols-1 gap-4 border-y-2 border-border-subtle py-4 sm:grid-cols-3">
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
                      <dd className="m-0 text-small font-semibold text-ink">
                        {recipe.captionStyle}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <Link
                      href={localizePath(locale, `/r/${recipe.id}`)}
                      className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper px-5 text-small font-semibold text-ink hover:bg-ink hover:text-paper"
                    >
                      {VIEW_RECIPE_LABEL[locale]}: {recipe.name}
                    </Link>
                    <a
                      href={localizePath(locale, `/studio?recipe=${recipe.id}`)}
                      className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-iris px-5 text-small font-semibold text-on-iris hover:bg-iris-pressed"
                    >
                      {dict.recipes.openInStudioLabel}
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
