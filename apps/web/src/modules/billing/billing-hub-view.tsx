"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Progress } from "../../components/ui/progress";
import { Skeleton } from "../../components/ui/skeleton";
import { formatNumber, type Locale } from "../../lib/i18n";
import { type BillingSnapshot, fetchBillingSnapshot } from "./billing-api";
import { hasLivePaidSubscription } from "./billing-catalog";
import { getBillingCopy } from "./billing-copy";
import { BillingHistoryTables } from "./billing-history-tables";
import { PlanComparisonGrid } from "./plan-comparison-grid";
import { TopupCards } from "./topup-cards";

export function BillingHubView({ locale }: { readonly locale: Locale }) {
  const copy = getBillingCopy(locale);
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchBillingSnapshot(fetch, controller.signal).then((data) => {
      if (!controller.signal.aborted) setSnapshot(data);
    });
    return () => controller.abort();
  }, []);

  const paidEligible = hasLivePaidSubscription(snapshot?.subscription);

  return (
    <div className="flex flex-col gap-8" data-testid="billing-hub">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-border pb-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-ink">{copy.hubTitle}</h1>
          <p className="max-w-prose text-body text-ink-muted">{copy.hubLead}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/${locale}/subscription`}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
          >
            {copy.subscriptionLinkLabel}
          </Link>
          <a
            href={`/${locale}/pricing`}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
          >
            {copy.pricingLinkLabel}
          </a>
        </div>
      </header>

      {snapshot === null ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5">
            <h2 className="text-h3 font-bold text-ink">{copy.walletTitle}</h2>
            {snapshot.wallet ? (
              <dl className="grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-small text-ink-muted">{copy.walletAvailable}</dt>
                  <dd className="font-mono text-h2 font-bold text-ink tabular-nums">
                    {formatNumber(snapshot.wallet.available, locale)}
                  </dd>
                </div>
                <div>
                  <dt className="text-small text-ink-muted">{copy.walletReserved}</dt>
                  <dd className="font-mono text-h2 font-bold text-ink tabular-nums">
                    {formatNumber(snapshot.wallet.reserved, locale)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-small text-ink-muted">{copy.cardUnavailable}</p>
            )}
          </section>

          <section className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5">
            <h2 className="text-h3 font-bold text-ink">{copy.quotaTitle}</h2>
            {snapshot.limits ? (
              <Progress
                label={copy.quotaUsed}
                value={snapshot.limits.freeRunsUsedThisMonth}
                max={Math.max(1, snapshot.limits.freeRunsLimit)}
                valueLabel={`${formatNumber(snapshot.limits.freeRunsUsedThisMonth, locale)} / ${formatNumber(snapshot.limits.freeRunsLimit, locale)}`}
              />
            ) : (
              <p className="text-small text-ink-muted">{copy.cardUnavailable}</p>
            )}
          </section>
        </div>
      )}

      <PlanComparisonGrid locale={locale} copy={copy} />
      <TopupCards locale={locale} copy={copy} eligible={paidEligible} />

      {snapshot !== null ? (
        <BillingHistoryTables
          locale={locale}
          copy={copy}
          payments={snapshot.payments}
          manualSessions={snapshot.manualSessions}
        />
      ) : null}
    </div>
  );
}
