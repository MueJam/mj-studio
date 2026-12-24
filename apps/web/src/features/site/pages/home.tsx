import BaseLayout from "../components/layout/base-layout";
import FaqSection from "../components/sections/faq-section";
import FinalCta from "../components/sections/final-cta";
import FounderNote from "../components/sections/founder-note";
import Hero from "../components/sections/hero";
import OutcomeStrip from "../components/sections/outcome-strip";
import PricingPreview from "../components/sections/pricing-preview";
import PrivacyBand from "../components/sections/privacy-band";
import ProofSections from "../components/sections/proof-sections";
import RecipesPreview from "../components/sections/recipes-preview";
import { HOME_FAQS } from "../data/faqs";
import { SITE } from "../data/site";

const jsonLd = [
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
      "Local editing with editable project file export",
    ],
  },
  {
    "@type": "FAQPage",
    mainEntity: HOME_FAQS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  },
];

export default function Index() {
  return (
    <BaseLayout
      title={SITE.title}
      description={SITE.description}
      path="/"
      ogImage="/og/home.png"
      jsonLd={jsonLd}
    >
      <Hero />
      <OutcomeStrip />
      <ProofSections />
      <FounderNote />
      <PrivacyBand />
      <RecipesPreview />
      <PricingPreview />
      <FaqSection />
      <FinalCta />
    </BaseLayout>
  );
}
