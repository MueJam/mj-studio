import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import {
  type BillingProductSpec,
  hasLivePaidSubscription,
  type SubscriptionSummaryDto,
} from "./billing-catalog";
import { type BillingCopy, planTierLabel } from "./billing-copy";

export type EligibilityState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly subscription: SubscriptionSummaryDto | null };

export function computeCheckoutGuards(product: BillingProductSpec, elig: EligibilityState) {
  const hasPaid = elig.status === "ready" && hasLivePaidSubscription(elig.subscription);
  // Matches apps/edge-api/src/routes/billing.ts checkEligibility() verbatim.
  const blocked409 = elig.status === "ready" && product.mode === "subscription" && hasPaid;
  const blocked403 = elig.status === "ready" && product.requiresPaidSubscription && !hasPaid;
  return {
    blocked409,
    blocked403,
    cardDisabled: elig.status !== "ready" || blocked409 || blocked403,
  };
}

export function checkoutProductTitle(product: BillingProductSpec, copy: BillingCopy): string {
  if (product.mode === "topup") return copy.topupPackTitle;
  const period = product.billingPeriod === "annual" ? copy.periodAnnual : copy.periodMonthly;
  return `${planTierLabel(product.planTier ?? "", copy)} · ${period}`;
}

export function CheckoutEligibilityNotices({
  copy,
  elig,
  blocked409,
  blocked403,
  onRetry,
}: {
  readonly copy: BillingCopy;
  readonly elig: EligibilityState;
  readonly blocked409: boolean;
  readonly blocked403: boolean;
  readonly onRetry: () => void;
}) {
  if (elig.status === "loading") {
    return <p className="text-small text-ink-muted">{copy.loadingEligibility}</p>;
  }
  if (elig.status === "error") {
    return (
      <Notice tone="error">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>{copy.eligibilityError}</span>
          <Button type="button" variant="secondary" onClick={onRetry}>
            {copy.retryLabel}
          </Button>
        </div>
      </Notice>
    );
  }
  if (blocked409) {
    return (
      <div data-testid="checkout-409-notice">
        <Notice tone="warning" title={copy.conflictActiveTitle}>
          {copy.conflictActiveBody}
        </Notice>
      </div>
    );
  }
  if (blocked403) {
    return (
      <div data-testid="checkout-403-notice">
        <Notice tone="warning" title={copy.topupBlockedTitle}>
          {copy.topupBlockedBody}
        </Notice>
      </div>
    );
  }
  return null;
}
