import { accessFaqs } from "./data/early-access";
import { AGENCY_FAQS, HOME_FAQS, PRICING_FAQS } from "./data/faqs";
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
      "AI Co-Director edits with visual diff approval",
      "One-click Editing Recipes and Brand Kits",
      "Captions, audio ducking, 16:9, 9:16 and 1:1 framing",
      "Local editing with clean 1080p and 4K exports",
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
export const agencyJsonLd = faqJsonLd(AGENCY_FAQS);
export const accessJsonLd = faqJsonLd(accessFaqs);
