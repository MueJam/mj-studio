import { Icon } from "@muejam/ui";
import { useState } from "react";
import { getPlanPrice, PLANS } from "../../data/plans";
import { cx } from "../../lib/cx";

type Billing = "monthly" | "annual";

export interface PlanCardsProps {
  readonly defaultBilling?: Billing;
  readonly headingLevel?: "h2" | "h3";
}

interface PlanCardProps {
  readonly plan: (typeof PLANS)[number];
  readonly headingLevel: "h2" | "h3";
}

function PlanCard({ plan, headingLevel }: PlanCardProps) {
  const Heading = headingLevel;
  const monthly = getPlanPrice(plan, "monthly");
  const annual = getPlanPrice(plan, "annual");
  return (
    <article className={cx(["plan-card", { "plan-card--featured": plan.featured }])}>
      <div className="plan-card__head">
        <div className="plan-card__title-row">
          <Heading className="plan-card__name">{plan.name}</Heading>
          {plan.featured && <span className="badge badge--solid">For weekly uploads</span>}
        </div>
        <p className="plan-card__tagline">{plan.tagline}</p>
      </div>

      <div className="plan-card__price-block">
        <div className="plan-card__price price-monthly">
          <span className="plan-card__amount">{monthly.display}</span>
          <span className="plan-card__cadence">{monthly.cadence}</span>
        </div>
        <div className="plan-card__price price-annual">
          <span className="plan-card__amount">{annual.display}</span>
          <span className="plan-card__cadence">{annual.cadence}</span>
        </div>
        <p className="plan-card__billed price-monthly">{monthly.billedNote}</p>
        <p className="plan-card__billed price-annual">{annual.billedNote}</p>
        {plan.monthly > 0 && (
          <p className="plan-card__savings">
            <span className="price-monthly">{monthly.savingsNote}</span>
            <span className="price-annual">{annual.savingsNote}</span>
          </p>
        )}
      </div>

      <a
        className={cx(["btn", "btn--block", plan.featured ? "btn--primary" : "btn--secondary"])}
        href={`/early-access?plan=${plan.planParam}`}
      >
        {plan.cta}
        <Icon name="arrow-right" size={18} />
      </a>

      <ul className="plan-card__features">
        {plan.features.map((feature) => (
          <li key={feature}>
            <span className="plan-card__check" aria-hidden="true">
              <Icon name="check" size={15} />
            </span>
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      {plan.later && <p className="plan-card__later">{plan.later}</p>}
    </article>
  );
}

export function PlanCards({ defaultBilling = "monthly", headingLevel = "h3" }: PlanCardsProps) {
  const [billing, setBilling] = useState<Billing>(defaultBilling);
  const status = billing === "annual" ? "Showing annual prices." : "Showing monthly prices.";
  return (
    <div className="plans" data-billing-root="" data-billing={billing}>
      <div className="plans__bar">
        {/* biome-ignore lint/a11y/useSemanticElements: compact billing toggle group, not a form field */}
        <div className="billing-toggle" role="group" aria-label="Billing period">
          <button
            type="button"
            className="billing-toggle__btn"
            data-billing-btn="monthly"
            aria-pressed={billing === "monthly"}
            onClick={() => setBilling("monthly")}
          >
            Monthly
          </button>
          <button
            type="button"
            className="billing-toggle__btn"
            data-billing-btn="annual"
            aria-pressed={billing === "annual"}
            onClick={() => setBilling("annual")}
          >
            Annual
            <span className="billing-toggle__save">Save up to $120</span>
          </button>
        </div>
        <p className="plans__bar-note">
          <span className="badge badge--iris">Planned launch pricing</span>
          <span>USD · No card today</span>
        </p>
      </div>

      <p className="visually-hidden" role="status" aria-live="polite" data-billing-status="">
        {status}
      </p>

      <div className="plans__grid">
        {PLANS.map((plan) => (
          <PlanCard key={plan.id} plan={plan} headingLevel={headingLevel} />
        ))}
      </div>
    </div>
  );
}

export default PlanCards;
