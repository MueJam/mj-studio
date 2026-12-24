import { Icon } from "@muejam/ui";
import BaseLayout from "../components/layout/base-layout";
import PlanCards from "../components/pricing/plan-cards";
import FinalCta from "../components/sections/final-cta";
import { PRICING_FAQS } from "../data/faqs";
import { pricingJsonLd } from "../routes-jsonld";

export default function Pricing() {
  return (
    <BaseLayout
      title="Pricing - simple plans in EGP | Muejam Studio"
      description="Start free, then choose Creator, Pro or Studio. Monthly and annual plans billed in Egyptian pounds through Paymob."
      path="/pricing"
      ogImage="/og/pricing.png"
      jsonLd={[pricingJsonLd]}
    >
      <section className="section plans-section" aria-labelledby="plans-title">
        <div className="container">
          <div className="section-head" data-reveal>
            <h1 id="plans-title">Free to start. One price when you publish every week.</h1>
            <p className="lede">
              The Free plan is genuinely useful. Paid plans add credits, private sync and larger
              libraries, billed in Egyptian pounds through Paymob. Cancel any time.
            </p>
          </div>

          <PlanCards defaultBilling="monthly" headingLevel="h3" />

          <p className="plans-section__fineprint">
            Prices are charged in EGP. Local cuts, captions and transcript tools use no AI credits;
            credits apply only to optional cloud steps.
          </p>
        </div>
      </section>

      <section className="section section--ruled" aria-labelledby="pricing-faq-title">
        <div className="container--narrow">
          <div className="section-head" data-reveal>
            <h2 id="pricing-faq-title">Billing questions.</h2>
          </div>
          <dl className="faq-list">
            {PRICING_FAQS.map((faq) => (
              <div key={faq.question} className="faq-list__item">
                <dt>{faq.question}</dt>
                <dd>{faq.answer}</dd>
              </div>
            ))}
          </dl>
          <p>
            <a className="arrow-link arrow-link--iris" href="/sign-up">
              <span>Create an account to choose a plan</span>
              <Icon name="arrow-right" size={18} />
            </a>
          </p>
        </div>
      </section>
      <FinalCta />
    </BaseLayout>
  );
}
