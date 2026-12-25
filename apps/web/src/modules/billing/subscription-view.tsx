"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "../../components/ui/badge";
import { Notice } from "../../components/ui/notice";
import { Skeleton } from "../../components/ui/skeleton";
import { formatEgp, formatNumber, type Locale } from "../../lib/i18n";
import { fetchSubscriptionStatus } from "./billing-api";
import { hasLivePaidSubscription, type SubscriptionSummaryDto } from "./billing-catalog";
import { getBillingCopy, planTierLabel } from "./billing-copy";

export function SubscriptionView({ locale }: { readonly locale: Locale }) {
  const copy = getBillingCopy(locale);
  const [state, setState] = useState<
    | { readonly status: "loading" }
    | { readonly status: "error" }
    | { readonly status: "ready"; readonly subscription: SubscriptionSummaryDto | null }
  >({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchSubscriptionStatus(fetch, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setState(res.ok ? { status: "ready", subscription: res.subscription } : { status: "error" });
    });
    return () => controller.abort();
  }, []);

  const sub = state.status === "ready" ? state.subscription : null;
  const active = hasLivePaidSubscription(sub);

  return (
    <div className="flex flex-col gap-6" data-testid="subscription-view">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-border pb-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-ink">{copy.subscriptionTitle}</h1>
          <p className="max-w-prose text-body text-ink-muted">{copy.subscriptionLead}</p>
        </div>
        <Link
          href={`/${locale}/billing`}
          className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
        >
          {copy.backToBilling}
        </Link>
      </header>

      {state.status === "loading" ? <Skeleton className="h-40 w-full" /> : null}
      {state.status === "error" ? <Notice tone="error">{copy.cardUnavailable}</Notice> : null}

      {state.status === "ready" && sub === null ? (
        <section className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5">
          <h2 className="text-h3 font-bold text-ink">{copy.noActiveSubTitle}</h2>
          <p className="text-small text-ink-muted">{copy.noActiveSubBody}</p>
          <Link
            href={`/${locale}/billing`}
            className="mj-focus-ring inline-flex min-h-11 w-fit items-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed"
          >
            {copy.choosePlan}
          </Link>
        </section>
      ) : null}

      {sub !== null ? (
        <section className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-5">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-small text-ink-muted">{copy.subPlanLabel}</dt>
              <dd className="text-h3 font-bold text-ink">{planTierLabel(sub.planTier, copy)}</dd>
            </div>
            <div>
              <dt className="text-small text-ink-muted">{copy.subPeriodLabel}</dt>
              <dd className="text-body font-semibold text-ink">{sub.billingPeriod}</dd>
            </div>
            <div>
              <dt className="text-small text-ink-muted">{copy.subStatusLabel}</dt>
              <dd>
                <Badge tone={active ? "success" : "warning"}>{sub.status}</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-small text-ink-muted">{copy.subAmountLabel}</dt>
              <dd className="font-mono text-body font-semibold text-ink tabular-nums">
                {formatEgp(sub.amountCents / 100, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-small text-ink-muted">{copy.subGrantLabel}</dt>
              <dd className="font-mono text-body font-semibold text-ink tabular-nums">
                {formatNumber(sub.monthlyCreditGrant, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-small text-ink-muted">{copy.subPeriodEndLabel}</dt>
              <dd className="font-mono text-body font-semibold text-ink tabular-nums">
                {sub.currentPeriodEnd.slice(0, 10)}
              </dd>
            </div>
          </dl>
          <Notice tone="info">{copy.subCancelNotice}</Notice>
        </section>
      ) : null}
    </div>
  );
}
