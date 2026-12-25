"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { formatEgp, formatNumber, interpolate, type Locale } from "../../lib/i18n";
import { fetchSubscriptionStatus } from "./billing-api";
import { BILLING_PRODUCTS, resolveProductKey } from "./billing-catalog";
import { getBillingCopy } from "./billing-copy";
import {
  CheckoutEligibilityNotices,
  checkoutProductTitle,
  computeCheckoutGuards,
  type EligibilityState,
} from "./checkout-eligibility-notices";
import { ManualReceiptForm } from "./manual-receipt-form";

export function CheckoutView({
  locale,
  rawProduct,
}: {
  readonly locale: Locale;
  readonly rawProduct: string | null;
}) {
  const copy = getBillingCopy(locale);
  const productKey = resolveProductKey(rawProduct);
  const [elig, setElig] = useState<EligibilityState>({ status: "loading" });

  const loadEligibility = useCallback(async (signal?: AbortSignal) => {
    setElig({ status: "loading" });
    const res = await fetchSubscriptionStatus(fetch, signal);
    if (signal?.aborted) return;
    setElig(res.ok ? { status: "ready", subscription: res.subscription } : { status: "error" });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadEligibility(controller.signal);
    return () => controller.abort();
  }, [loadEligibility]);

  if (productKey === null) {
    return (
      <div className="flex flex-col gap-4" data-testid="checkout-invalid-product">
        <h1 className="text-h1 font-bold text-ink">{copy.invalidProductTitle}</h1>
        <p className="text-body text-ink-muted">{copy.invalidProductBody}</p>
        <Link
          href={`/${locale}/billing`}
          className="mj-focus-ring inline-flex min-h-11 w-fit items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
        >
          {copy.backToBilling}
        </Link>
      </div>
    );
  }

  const product = BILLING_PRODUCTS[productKey];
  const priceLabel = formatEgp(product.amountCents / 100, locale);
  const guards = computeCheckoutGuards(product, elig);

  return (
    <div className="flex flex-col gap-6" data-testid="checkout-view">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-border pb-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-ink">{copy.checkoutTitle}</h1>
          <p className="max-w-prose text-body text-ink-muted">{copy.checkoutLead}</p>
        </div>
        <Link
          href={`/${locale}/billing`}
          className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
        >
          {copy.backToBilling}
        </Link>
      </header>
      <section className="flex flex-col gap-2 border-2 border-border bg-paper-raised p-5">
        <h2 className="text-h3 font-bold text-ink">{copy.orderSummaryTitle}</h2>
        <p className="text-body font-semibold text-ink">{checkoutProductTitle(product, copy)}</p>
        <p className="font-mono text-h2 font-bold text-ink tabular-nums">{priceLabel}</p>
        <p className="text-small text-ink-muted">
          {interpolate(copy.creditsPerMonth, {
            credits: formatNumber(product.creditGrant, locale),
          })}
        </p>
      </section>
      <CheckoutEligibilityNotices
        copy={copy}
        elig={elig}
        blocked409={guards.blocked409}
        blocked403={guards.blocked403}
        onRetry={() => void loadEligibility()}
      />
      <section className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5">
        <h2 className="text-h3 font-bold text-ink">{copy.cardSectionTitle}</h2>
        <p className="text-small text-ink-muted">{copy.cardSectionDesc}</p>
        <form method="POST" action="/api/payments/paymob" data-testid="paymob-card-form">
          <input type="hidden" name="product_key" value={product.sku} />
          <Button type="submit" disabled={guards.cardDisabled} data-testid="paymob-card-submit">
            {interpolate(copy.cardSubmitLabel, { amount: priceLabel })}
          </Button>
        </form>
      </section>
      <section
        className="flex flex-col gap-1 border-2 border-border-subtle bg-paper-raised p-5"
        data-testid="wallet-unavailable-section"
      >
        <h2 className="text-h3 font-bold text-ink-muted">{copy.walletSectionTitle}</h2>
        <p className="text-small text-ink-muted">{copy.walletSectionDesc}</p>
      </section>
      <ManualReceiptForm locale={locale} copy={copy} product={product} />
    </div>
  );
}
