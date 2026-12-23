// Generated from MJw Astro source (pages/pricing.astro).

import { Icon } from "@muejam/ui";
import BaseLayout from "../components/layout/base-layout";
import PlanCards from "../components/pricing/plan-cards";
import FinalCta from "../components/sections/final-cta";
import PricingDetails from "../components/sections/pricing-details";
import { FOUNDING_PASS, formatUsd } from "../data/plans";
import { pricingJsonLd } from "../routes-jsonld";

export default function Pricing() {
  return (
    <BaseLayout
      title="Pricing - a $99 Founding Pass, then one honest plan | Muejam Studio"
      description="The Founding Creator Pass is $99 for a full year of Creator, normally $180. See the three planned launch plans, AI credit rates and the $299 Agency Pilot."
      path="/pricing"
      ogImage="/og/pricing.png"
      jsonLd={[pricingJsonLd]}
    >
      <section className="founding ambient-wash" aria-labelledby="founding-title">
        <div className="container">
          <div className="founding__band">
            <div className="founding__copy">
              <h1 id="founding-title" className="founding__title">
                <span className="founding__price">{formatUsd(FOUNDING_PASS.price)}</span>
                <span className="founding__title-text">for your first year of Creator.</span>
              </h1>
              <p className="founding__lede">
                The Founding Creator Pass is a full year of the Creator plan - normally
                {formatUsd(FOUNDING_PASS.normalPrice)} - plus a done-with-you rough cut for one of
                your videos. {FOUNDING_PASS.seatsPerBatch} seats per batch, opened in order. No card
                is charged today.
              </p>
              <div className="founding__actions">
                <a className="btn btn--primary btn--lg" href={FOUNDING_PASS.href}>
                  {FOUNDING_PASS.cta}
                  <Icon name="arrow-right" size={19} />
                </a>
                <a className="arrow-link" href="#plans">
                  <span>See the launch plans</span>
                  <Icon name="arrow-down" size={18} />
                </a>
              </div>
              <p className="founding__note">Planned launch pricing · USD · No card today</p>
            </div>

            <div className="founding__panel">
              <p className="founding__panel-label">What the pass includes</p>
              <ul className="founding__points">
                {FOUNDING_PASS.points.map((point) => (
                  <li key={point}>
                    <span className="founding__check" aria-hidden="true">
                      <Icon name="check" size={15} />
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
              <p className="founding__panel-foot">
                Your seat is only confirmed when your batch opens and you accept the invitation.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="plans" className="section plans-section" aria-labelledby="plans-title">
        <div className="container">
          <div className="section-head" data-reveal>
            <h2 id="plans-title">Free to start. One price when you publish every week.</h2>
            <p className="lede">
              These are the planned prices for the first public release. The Free plan is genuinely
              useful, every paid plan removes the limits that get in the way, and nothing is charged
              until you confirm a seat.
            </p>
          </div>

          <PlanCards defaultBilling="monthly" headingLevel="h3" />

          <p className="plans-section__fineprint">
            Annual prices are shown for planning. Launch prices will be confirmed in writing before
            any card is charged. AI credits are only used for optional cloud steps; local cuts,
            captions and exports use none.
          </p>
        </div>
      </section>

      <PricingDetails />
      <FinalCta />
    </BaseLayout>
  );
}
