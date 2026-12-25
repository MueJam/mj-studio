"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "../../components/ui/badge";
import { formatEgp, formatNumber, interpolate, type Locale } from "../../lib/i18n";
import {
  BILLING_PRODUCTS,
  type BillingPeriod,
  SUBSCRIPTION_SKUS_BY_PERIOD,
} from "./billing-catalog";
import { type BillingCopy, planTierLabel } from "./billing-copy";

export function PlanComparisonGrid({
  locale,
  copy,
}: {
  readonly locale: Locale;
  readonly copy: BillingCopy;
}) {
  const [period, setPeriod] = useState<BillingPeriod>("monthly");
  const skus = SUBSCRIPTION_SKUS_BY_PERIOD[period];

  return (
    <section className="flex flex-col gap-4" aria-labelledby="billing-plans-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="billing-plans-heading" className="text-h2 font-bold text-ink">
          {copy.plansTitle}
        </h2>
        <fieldset
          aria-label={copy.plansTitle}
          className="inline-flex border-2 border-border bg-paper-raised p-1"
        >
          <button
            type="button"
            data-testid="billing-period-monthly"
            aria-pressed={period === "monthly"}
            onClick={() => setPeriod("monthly")}
            className={`mj-focus-ring min-h-11 px-4 text-small font-semibold ${
              period === "monthly" ? "bg-iris text-on-iris" : "text-ink hover:bg-paper-deep"
            }`}
          >
            {copy.periodMonthly}
          </button>
          <button
            type="button"
            data-testid="billing-period-annual"
            aria-pressed={period === "annual"}
            onClick={() => setPeriod("annual")}
            className={`mj-focus-ring min-h-11 px-4 text-small font-semibold ${
              period === "annual" ? "bg-iris text-on-iris" : "text-ink hover:bg-paper-deep"
            }`}
          >
            {copy.periodAnnual}
          </button>
        </fieldset>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {skus.map((sku) => {
          const product = BILLING_PRODUCTS[sku];
          const priceLabel = formatEgp(product.amountCents / 100, locale);
          const creditsLabel = interpolate(copy.creditsPerMonth, {
            credits: formatNumber(product.creditGrant, locale),
          });
          return (
            <article
              key={sku}
              data-testid={`plan-card-${sku}`}
              className="flex flex-col justify-between gap-4 border-2 border-border bg-paper-raised p-5"
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-h3 font-bold text-ink">
                    {planTierLabel(product.planTier ?? "", copy)}
                  </h3>
                  {product.featured ? <Badge tone="info">{copy.popularBadge}</Badge> : null}
                </div>
                <p className="font-mono text-h2 font-bold text-ink tabular-nums">
                  {priceLabel}{" "}
                  <span className="text-small font-normal text-ink-muted">
                    {period === "annual" ? copy.perYear : copy.perMonth}
                  </span>
                </p>
                <p className="text-small text-ink-muted">{creditsLabel}</p>
                {product.annualSavingsEgp > 0 ? (
                  <Badge tone="success">
                    {interpolate(copy.saveAmount, {
                      amount: formatEgp(product.annualSavingsEgp, locale),
                    })}
                  </Badge>
                ) : null}
              </div>
              <Link
                href={`/${locale}/checkout?product=${encodeURIComponent(sku)}`}
                data-testid={`plan-cta-${sku}`}
                className="mj-focus-ring inline-flex min-h-11 w-full items-center justify-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed"
              >
                {copy.choosePlan}
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
}
