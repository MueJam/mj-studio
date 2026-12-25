import type { SiteDictionary } from "../lib/i18n/types";
import type { Locale } from "../lib/locale";
import { AR_DICTIONARY } from "./ar";
import { EN_DICTIONARY } from "./en";

export const DICTIONARIES: Record<Locale, SiteDictionary> = {
  ar: AR_DICTIONARY,
  en: EN_DICTIONARY,
};

export {
  type CatalogPlanSpec,
  getPlanCatalogById,
  OG_ASSETS,
  PLAN_CATALOG,
  PLAN_IDS,
  type PlanId,
  STARTER_RECIPE_IDS,
  STARTER_RECIPES_META,
  type StarterRecipeId,
  type StarterRecipeMeta,
  TOPUP_CATALOG,
} from "./shared/catalog";
