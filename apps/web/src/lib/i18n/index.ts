import { DICTIONARIES } from "../../content";
import type { Locale } from "../locale";
import type { DictionaryNamespace, SiteDictionary } from "./types";

export {
  DEFAULT_LOCALE,
  getLocaleDirection,
  isLocale,
  type Locale,
  localizePath,
  SUPPORTED_LOCALES,
} from "../locale";
export {
  extractPlaceholders,
  formatCopyright,
  formatEgp,
  formatNumber,
  interpolate,
} from "./format";
export { checkDictionaryParity, isParityClean, type ParityReport } from "./parity";
export type {
  AboutPageCopy,
  AgenciesPageCopy,
  AuthCopy,
  CommonCopy,
  DictionaryNamespace,
  DocsPageCopy,
  EditPageCopy,
  GlossaryTerms,
  HomeCopy,
  LocalizedFaq,
  LocalizedPlan,
  LocalizedRecipe,
  LocalizedTopUp,
  ManifestCopy,
  NavCopy,
  NavGroup,
  PricingCopy,
  RecipesCopy,
  SeoDictionary,
  SeoEntry,
  SiteDictionary,
  SystemCopy,
  WorkspaceCopy,
} from "./types";

/**
 * Returns the typed marketing/auth/workspace dictionary for the given locale.
 * Note: Isolated `(studio)` keeps using `modules/studio/runtime-bridge/studio-copy.ts`
 * so Studio never pulls marketing dictionaries into its isolated bundle.
 */
export function getDictionary(locale: Locale): SiteDictionary {
  return DICTIONARIES[locale];
}

export function getNamespace<K extends DictionaryNamespace>(
  locale: Locale,
  namespace: K,
): SiteDictionary[K] {
  return DICTIONARIES[locale][namespace];
}
