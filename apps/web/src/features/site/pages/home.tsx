// Generated from MJw Astro source (pages/index.astro).

import BaseLayout from "../components/layout/base-layout";
import DemoSection from "../components/sections/demo-section";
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
      "AI Co-Director edits with visual diff approval",
      "One-click Editing Recipes and Brand Kits",
      "Captions, audio ducking, 16:9, 9:16 and 1:1 framing",
      "Local editing with clean 1080p and 4K exports",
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
      <DemoSection />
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
