import { RECIPE_SLUG_REGEX } from "@muejam/sdk";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  STARTER_RECIPE_IDS,
  STARTER_RECIPES_META,
  type StarterRecipeId,
} from "../../../../../../content/shared/catalog";
import { getDictionary } from "../../../../../../lib/i18n";
import { isLocale } from "../../../../../../lib/locale";
import { buildPublicMetadata } from "../../../../../../lib/seo";
import { RecipeDetailPageView } from "../../../../../../modules/marketing/pages/recipe-detail-page";

export const dynamicParams = false;

function findStarterRecipeId(slug: string): StarterRecipeId | null {
  if (!RECIPE_SLUG_REGEX.test(slug)) return null;
  const match = STARTER_RECIPES_META.find((item) => item.id === slug);
  return match?.id ?? null;
}

export function generateStaticParams() {
  return STARTER_RECIPE_IDS.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const recipeId = findStarterRecipeId(slug);
  if (!isLocale(locale) || recipeId === null) return {};
  const dict = getDictionary(locale);
  const recipe = dict.recipes.items.find((item) => item.id === recipeId);
  const meta = STARTER_RECIPES_META.find((item) => item.id === recipeId);
  if (recipe === undefined || meta === undefined) return {};
  return buildPublicMetadata({
    locale,
    pathname: `/r/${recipeId}`,
    title: recipe.name,
    description: recipe.summary,
    ogImage: meta.ogImage,
    ogAlt: recipe.summary,
  }) as Metadata;
}

export default async function RecipeDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const recipeId = findStarterRecipeId(slug);
  if (!isLocale(locale) || recipeId === null) notFound();
  return <RecipeDetailPageView locale={locale} recipeId={recipeId} />;
}
