import type { SiteDictionary } from "../../lib/i18n/types";
import { AR_PRICING, AR_RECIPES } from "./commerce";
import { AR_COMMON, AR_GLOSSARY, AR_MANIFEST, AR_NAV, AR_SYSTEM } from "./core";
import { AR_ABOUT, AR_AGENCIES, AR_DOCS, AR_EDIT, AR_HOME } from "./marketing";
import { AR_AUTH, AR_SEO, AR_WORKSPACE } from "./product";

export const AR_DICTIONARY = {
  common: AR_COMMON,
  glossary: AR_GLOSSARY,
  nav: AR_NAV,
  manifest: AR_MANIFEST,
  system: AR_SYSTEM,
  home: AR_HOME,
  edit: AR_EDIT,
  agencies: AR_AGENCIES,
  about: AR_ABOUT,
  docs: AR_DOCS,
  pricing: AR_PRICING,
  recipes: AR_RECIPES,
  auth: AR_AUTH,
  workspace: AR_WORKSPACE,
  seo: AR_SEO,
} satisfies SiteDictionary;
