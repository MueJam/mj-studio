import { Icon } from "@muejam/ui";
import PlanCards from "../pricing/plan-cards";

export default function PricingPreview() {
  return (
    <section className="section pricing-preview" aria-labelledby="pricing-preview-title">
      <div className="container">
        <div className="section-head" data-reveal>
          <h2 id="pricing-preview-title">
            Free to start. <em className="italic-accent">Simple when you grow.</em>
          </h2>
          <p className="lede">
            Start free and upgrade when you publish every week. Every paid plan is billed in
            Egyptian pounds through Paymob, with no hidden extras.
          </p>
        </div>

        <PlanCards defaultBilling="monthly" headingLevel="h3" />

        <div className="pricing-preview__foot">
          <a className="arrow-link arrow-link--iris" href="/pricing">
            <span>See full pricing and credits</span>
            <Icon name="arrow-right" size={18} />
          </a>
        </div>
      </div>
    </section>
  );
}
