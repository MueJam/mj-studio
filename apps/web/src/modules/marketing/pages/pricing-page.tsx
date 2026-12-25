import { getDictionary, type Locale } from "../../../lib/i18n";
import { buildPricingJsonLd } from "../../../lib/seo";
import { FaqSection } from "../sections/faq-section";
import { JsonLdScript } from "../sections/json-ld-script";
import { PageIntro } from "../sections/page-intro";
import { PricingBoard } from "../sections/pricing-board";

export interface PricingPageViewProps {
  readonly locale: Locale;
}

export function PricingPageView({ locale }: PricingPageViewProps) {
  const dict = getDictionary(locale);

  return (
    <>
      <JsonLdScript data={buildPricingJsonLd(locale)} />
      <PageIntro locale={locale} heading={dict.pricing.heading} lead={dict.pricing.lead} />
      <section className="border-b-2 border-border bg-paper-raised">
        <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <PricingBoard locale={locale} copy={dict.pricing} />
        </div>
      </section>
      <FaqSection id="pricing-faq" heading={dict.pricing.faqHeading} items={dict.pricing.faqs} />
    </>
  );
}
