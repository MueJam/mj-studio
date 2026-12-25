import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import type { CatalogPlanSpec } from "../../../content/shared/catalog";
import { formatEgp, formatNumber, interpolate } from "../../../lib/i18n/format";
import type { LocalizedPlan, PricingCopy } from "../../../lib/i18n/types";
import { type Locale, localizePath } from "../../../lib/locale";

export type BillingCycle = "monthly" | "annual";

export interface PricingPlanRowProps {
  readonly locale: Locale;
  readonly cycle: BillingCycle;
  readonly spec: CatalogPlanSpec;
  readonly localized: LocalizedPlan;
  readonly copy: PricingCopy;
}

export function PricingPlanRow({ locale, cycle, spec, localized, copy }: PricingPlanRowProps) {
  const isFree = spec.id === "free";
  const price = cycle === "annual" ? spec.annualEgp : spec.monthlyEgp;
  const periodLabel = cycle === "annual" ? copy.perYearLabel : copy.perMonthLabel;

  return (
    <article
      data-plan-id={spec.id}
      className="grid grid-cols-1 gap-6 border-b-2 border-border py-8 lg:grid-cols-12 lg:items-start"
    >
      <div className="flex flex-col gap-2 lg:col-span-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 text-h3 font-bold text-ink">{localized.name}</h2>
          {localized.badge ? <Badge tone="warning">{localized.badge}</Badge> : null}
        </div>
        <p className="m-0 text-small leading-relaxed text-ink">{localized.tagline}</p>
      </div>

      <div className="flex flex-col gap-1 lg:col-span-3">
        <p className="m-0 font-mono text-h2 font-bold tabular-nums text-ink">
          {formatEgp(price, locale)}
        </p>
        <p className="m-0 text-small text-ink">{periodLabel}</p>
        {cycle === "annual" && spec.annualSavingsEgp > 0 ? (
          <p className="m-0 text-small font-semibold text-cairo-blue">
            {interpolate(copy.annualSavingsTemplate, {
              amount: formatEgp(spec.annualSavingsEgp, locale),
            })}
          </p>
        ) : null}
        {spec.monthlyCredits > 0 ? (
          <p className="m-0 pt-1 text-small text-ink">
            {interpolate(copy.creditsTemplate, {
              credits: formatNumber(spec.monthlyCredits, locale),
            })}
          </p>
        ) : null}
      </div>

      <ul className="m-0 flex list-disc flex-col gap-1.5 ps-5 text-small text-ink lg:col-span-4">
        {localized.features.map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>

      <div className="flex lg:col-span-2 lg:justify-end">
        {isFree ? (
          <a
            href={localizePath(locale, "/studio")}
            className="mj-focus-ring inline-flex min-h-11 w-full items-center justify-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris transition-colors duration-150 hover:bg-iris-pressed motion-reduce:transition-none lg:w-auto"
          >
            {localized.ctaLabel}
          </a>
        ) : (
          <Button type="button" variant="secondary" disabled className="w-full lg:w-auto">
            {localized.ctaLabel}
          </Button>
        )}
      </div>
    </article>
  );
}
