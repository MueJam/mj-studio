import { HOME_FAQS, PRICING_FAQS } from "./data/faqs";
import { RECIPES } from "./data/recipes";
import { SITE } from "./data/site";

export function faqJsonLd(
  items: readonly { readonly question: string; readonly answer: string }[],
) {
  return {
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

export const homeJsonLd = [
  {
    "@type": "SoftwareApplication",
    name: "Muejam Studio",
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Web browser (Chrome or Edge recommended)",
    url: SITE.url,
    description: SITE.description,
    featureList: [
      "Cut dead air from a transcript and remove pauses",
      "Visual diff review for proposed edits",
      "One-click Editing Recipes and Brand Kits",
      "Captions across 16:9, 9:16, 1:1 and 4:5 framing",
      "Local browser editing with project file export",
    ],
  },
  faqJsonLd(HOME_FAQS),
];

export const recipeJsonLd = {
  "@type": "ItemList",
  name: "Muejam Editing Recipes",
  itemListElement: RECIPES.map((recipe, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: recipe.name,
    description: recipe.summary,
  })),
};

export const pricingJsonLd = faqJsonLd(PRICING_FAQS);
