import type { StarterRecipeId } from "../../content/shared/catalog";
import { getDictionary, type Locale, type LocalizedFaq, localizePath } from "../i18n";
import { absoluteUrl, resolveSiteOrigin } from "./origin";

const CONTEXT = "https://schema.org" as const;

export function buildOrganizationJsonLd(locale: Locale, origin: string = resolveSiteOrigin()) {
  const dict = getDictionary(locale);
  return {
    "@context": CONTEXT,
    "@type": "Organization",
    name: dict.common.brand,
    url: absoluteUrl(localizePath(locale, "/"), origin),
    logo: absoluteUrl("/apple-touch-icon.png", origin),
  };
}

export function buildFaqJsonLd(items: readonly LocalizedFaq[]) {
  return {
    "@context": CONTEXT,
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildHomeJsonLd(locale: Locale, origin: string = resolveSiteOrigin()) {
  const dict = getDictionary(locale);
  const featureList =
    locale === "ar"
      ? [
          "تحرير خط زمني محلي بدقة الإطار داخل المتصفح",
          "تهذيب يدوي من ملفات نص JSON قابلة للتراجع",
          "مراجعة الفروقات البصرية لمقترحات التعديل المحلية",
          "ثلاث وصفات تحرير جاهزة مع إدارة الهويات البصرية",
          "معاينة أبعاد الكادر 16:9 و9:16 و1:1 و4:5",
          "نسخ احتياطي واستيراد لملفات مشروع .muejam.json",
          "تصدير صوت WAV محلي للمقاطع المستوردة",
        ]
      : [
          "Frame-exact local timeline editing in the browser",
          "Manual transcript JSON rough cuts with deterministic undo",
          "Visual timeline diff review for local edit proposals",
          "Three starter Editing Recipes and Brand Kits management",
          "Stage framing preview across 16:9, 9:16, 1:1, and 4:5",
          "Portable .muejam.json project backup and import",
          "Local WAV audio export for imported media clips",
        ];

  return [
    {
      "@context": CONTEXT,
      "@type": "SoftwareApplication",
      name: dict.common.brand,
      applicationCategory: "MultimediaApplication",
      operatingSystem:
        locale === "ar" ? "متصفح Chrome أو Edge لسطح المكتب" : "Desktop Chrome or Edge web browser",
      url: absoluteUrl(localizePath(locale, "/"), origin),
      inLanguage: locale,
      description: dict.seo.home.description,
      featureList,
    },
    buildFaqJsonLd(dict.home.faqs),
  ];
}

export function buildPricingJsonLd(locale: Locale) {
  return buildFaqJsonLd(getDictionary(locale).pricing.faqs);
}

export function buildRecipesListJsonLd(locale: Locale, origin: string = resolveSiteOrigin()) {
  const dict = getDictionary(locale);
  return {
    "@context": CONTEXT,
    "@type": "ItemList",
    name: dict.recipes.heading,
    itemListElement: dict.recipes.items.map((recipe, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: recipe.name,
      description: recipe.summary,
      url: absoluteUrl(localizePath(locale, `/r/${recipe.id}`), origin),
    })),
  };
}

export function buildRecipeDetailJsonLd(
  locale: Locale,
  recipeId: StarterRecipeId,
  origin: string = resolveSiteOrigin(),
) {
  const dict = getDictionary(locale);
  const recipe = dict.recipes.items.find((item) => item.id === recipeId);
  if (recipe === undefined) {
    throw new Error(`Unknown starter recipe id: ${recipeId}`);
  }
  return {
    "@context": CONTEXT,
    "@type": "HowTo",
    name: recipe.name,
    description: recipe.description,
    inLanguage: locale,
    url: absoluteUrl(localizePath(locale, `/r/${recipe.id}`), origin),
    author: {
      "@type": "Organization",
      name: dict.common.brand,
    },
    step: recipe.steps.map((text, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      text,
    })),
  };
}

/**
 * Serializes JSON-LD safely for embedding inside `<script type="application/ld+json">`.
 * Escapes HTML/JS terminators so untrusted strings can never break out of the script element.
 */
export function serializeJsonLd(payload: unknown): string {
  return JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
