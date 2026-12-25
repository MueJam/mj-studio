import Link from "next/link";
import { Badge } from "../../components/ui/badge";
import { formatEgp, formatNumber, type Locale } from "../../lib/i18n";
import { BILLING_PRODUCTS } from "./billing-catalog";
import type { BillingCopy } from "./billing-copy";

export function TopupCards({
  locale,
  copy,
  eligible,
}: {
  readonly locale: Locale;
  readonly copy: BillingCopy;
  readonly eligible: boolean;
}) {
  const topup = BILLING_PRODUCTS.topup_200;
  return (
    <section className="flex flex-col gap-3" aria-labelledby="billing-topup-heading">
      <h2 id="billing-topup-heading" className="text-h2 font-bold text-ink">
        {copy.topupTitle}
      </h2>
      <article
        data-testid="topup-card-topup_200"
        className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-h3 font-bold text-ink">{copy.topupPackTitle}</h3>
            <Badge tone={eligible ? "success" : "warning"}>
              {formatNumber(topup.creditGrant, locale)}
            </Badge>
          </div>
          <p className="text-small text-ink-muted">{copy.topupPackDesc}</p>
          {!eligible ? <p className="text-small text-ink-muted">{copy.topupRequiresPaid}</p> : null}
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          <p className="font-mono text-h3 font-bold text-ink tabular-nums">
            {formatEgp(topup.amountCents / 100, locale)}
          </p>
          {eligible ? (
            <Link
              href={`/${locale}/checkout?product=topup_200`}
              data-testid="topup-cta-topup_200"
              className="mj-focus-ring inline-flex min-h-11 items-center justify-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed"
            >
              {copy.topupBuyLabel}
            </Link>
          ) : (
            <button
              type="button"
              disabled
              data-testid="topup-cta-disabled"
              className="inline-flex min-h-11 cursor-not-allowed items-center justify-center border-2 border-border-subtle bg-paper-deep px-4 text-small font-semibold text-ink-muted"
            >
              {copy.topupBuyLabel}
            </button>
          )}
        </div>
      </article>
    </section>
  );
}
