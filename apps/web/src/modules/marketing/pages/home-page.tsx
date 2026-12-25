import type { ReactNode } from "react";
import { getDictionary, type Locale } from "../../../lib/i18n";
import { buildHomeJsonLd } from "../../../lib/seo";
import { FaqSection } from "../sections/faq-section";
import { HeroSection } from "../sections/hero-section";
import { JsonLdScript } from "../sections/json-ld-script";
import { ProofBand } from "../sections/proof-band";
import { RecipesBand } from "../sections/recipes-band";

export interface HomePageViewProps {
  readonly locale: Locale;
  readonly filmSlot?: ReactNode;
}

export function HomePageView({ locale, filmSlot }: HomePageViewProps) {
  const dict = getDictionary(locale);

  return (
    <>
      <JsonLdScript data={buildHomeJsonLd(locale)} />
      <HeroSection locale={locale} filmSlot={filmSlot} />
      <ProofBand locale={locale} />
      <RecipesBand locale={locale} />
      <FaqSection id="home-faq" heading={dict.home.faqHeading} items={dict.home.faqs} />
    </>
  );
}
