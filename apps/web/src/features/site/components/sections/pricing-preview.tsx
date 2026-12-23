// Generated from MJw Astro source (components/sections/PricingPreview.astro).

import { Icon } from "@muejam/ui";
import PlanCards from "../pricing/plan-cards";

export default function PricingPreview() {
  return (
    <section className="section pricing-preview" aria-labelledby="pricing-preview-title">
      <div className="container">
        <div className="section-head" data-reveal>
          <h2 id="pricing-preview-title">
            Free to start. <em className="italic-accent">Zero watermarks.</em>
          </h2>
          <p className="lede">
            Start free at launch. Go Creator when you publish every week — $19 a month, or $99 for
            your first year with the Founding Creator Pass, normally $180.
          </p>
        </div>

        <PlanCards defaultBilling="monthly" headingLevel="h3" />

        <div className="pricing-preview__foot">
          <a className="arrow-link arrow-link--iris" href="/pricing">
            <span>See full pricing, credits and the Agency Pilot</span>
            <Icon name="arrow-right" size={18} />
          </a>
        </div>
      </div>
    </section>
  );
}
