import type { SiteDictionary } from "../../lib/i18n/types";
import { EN_PRICING, EN_RECIPES } from "./commerce";
import { EN_COMMON, EN_GLOSSARY, EN_MANIFEST, EN_NAV, EN_SYSTEM } from "./core";
import { EN_ABOUT, EN_AGENCIES, EN_DOCS, EN_EDIT, EN_HOME } from "./marketing";
import { EN_AUTH, EN_SEO, EN_WORKSPACE } from "./product";

export const EN_DICTIONARY = {
  common: EN_COMMON,
  glossary: EN_GLOSSARY,
  nav: EN_NAV,
  manifest: EN_MANIFEST,
  system: EN_SYSTEM,
  home: EN_HOME,
  edit: EN_EDIT,
  agencies: EN_AGENCIES,
  about: EN_ABOUT,
  docs: EN_DOCS,
  pricing: EN_PRICING,
  recipes: EN_RECIPES,
  auth: EN_AUTH,
  workspace: EN_WORKSPACE,
  seo: EN_SEO,
} satisfies SiteDictionary;
