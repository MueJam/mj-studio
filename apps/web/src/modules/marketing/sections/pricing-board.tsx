"use client";

import { useState } from "react";
import { Notice } from "../../../components/ui/notice";
import { PLAN_CATALOG, TOPUP_CATALOG } from "../../../content/shared/catalog";
import { formatEgp } from "../../../lib/i18n/format";
import type { PricingCopy } from "../../../lib/i18n/types";
import type { Locale } from "../../../lib/locale";
import { type BillingCycle, PricingPlanRow } from "./pricing-plan-row";

export type { BillingCycle } from "./pricing-plan-row";

export interface PricingBoardProps {
  readonly locale: Locale;
  readonly copy: PricingCopy;
}

export function PricingBoard({ locale, copy }: PricingBoardProps) {
  const [cycle, setCycle] = useState<BillingCycle>("monthly");

  const toggleBase =
    "mj-focus-ring inline-flex min-h-11 items-center border-2 border-border px-5 text-small font-semibold transition-colors duration-150 motion-reduce:transition-none";

  return (
    <div data-billing-root data-billing={cycle} className="flex flex-col gap-10">
      <div className="flex flex-col gap-6 border-b-2 border-border pb-8 lg:flex-row lg:items-center lg:justify-between">
        <Notice tone="warning" title={copy.gateNoticeTitle} className="max-w-3xl">
          {copy.gateNoticeBody}
        </Notice>

        <fieldset className="m-0 flex shrink-0 border-0 p-0">
          <legend className="mj-sr-only">
            {copy.monthlyLabel} / {copy.annualLabel}
          </legend>
          <div className="inline-flex">
            <button
              type="button"
              aria-pressed={cycle === "monthly"}
              onClick={() => setCycle("monthly")}
              className={`${toggleBase} ${
                cycle === "monthly"
                  ? "bg-ink text-paper"
                  : "bg-paper-raised text-ink hover:bg-paper-deep"
              }`}
            >
              {copy.monthlyLabel}
            </button>
            <button
              type="button"
              aria-pressed={cycle === "annual"}
              onClick={() => setCycle("annual")}
              className={`${toggleBase} -ms-0.5 ${
                cycle === "annual"
                  ? "bg-ink text-paper"
                  : "bg-paper-raised text-ink hover:bg-paper-deep"
              }`}
            >
              {copy.annualLabel}
            </button>
          </div>
        </fieldset>
      </div>

      <div className="flex flex-col border-t-2 border-border">
        {PLAN_CATALOG.map((spec) => {
          const localized = copy.plans.find((item) => item.id === spec.id);
          if (localized === undefined) return null;
          return (
            <PricingPlanRow
              key={spec.id}
              locale={locale}
              cycle={cycle}
              spec={spec}
              localized={localized}
              copy={copy}
            />
          );
        })}
      </div>

      <section
        aria-labelledby="topup-heading"
        className="grid grid-cols-1 gap-4 border-2 border-border bg-paper-deep p-6 sm:grid-cols-12 sm:items-center"
      >
        <div className="flex flex-col gap-1 sm:col-span-8">
          <h2 id="topup-heading" className="m-0 text-h3 font-bold text-ink">
            {copy.topUpHeading}
          </h2>
          <p className="m-0 text-body font-semibold text-ink">{copy.topUp.name}</p>
          <p className="m-0 text-small text-ink">
            {copy.topUp.description} {copy.topUp.eligibilityNote}
          </p>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-4 sm:items-end">
          <p className="m-0 font-mono text-h2 font-bold tabular-nums text-ink">
            {formatEgp(TOPUP_CATALOG.priceEgp, locale)}
          </p>
        </div>
      </section>
    </div>
  );
}
