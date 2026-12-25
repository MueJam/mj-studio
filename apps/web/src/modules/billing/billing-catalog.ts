import { PLAN_CATALOG, TOPUP_CATALOG } from "../../content/shared/catalog";

export type BillingProductKey =
  | "creator_monthly"
  | "creator_annual"
  | "pro_monthly"
  | "pro_annual"
  | "studio_monthly"
  | "studio_annual"
  | "topup_200";

export type PaidPlanTier = "creator" | "pro" | "studio";
export type BillingPeriod = "monthly" | "annual";

export interface BillingProductSpec {
  readonly sku: BillingProductKey;
  readonly mode: "subscription" | "topup";
  readonly planTier: PaidPlanTier | null;
  readonly billingPeriod: BillingPeriod | null;
  readonly amountCents: number;
  readonly currency: "EGP";
  readonly creditGrant: number;
  readonly annualSavingsEgp: number;
  readonly requiresPaidSubscription: boolean;
  readonly supportsManualReceipt: boolean;
  readonly featured: boolean;
}

export interface SubscriptionSummaryDto {
  readonly id: string;
  readonly planTier: string;
  readonly billingPeriod: string;
  readonly status: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly monthlyCreditGrant: number;
  readonly currentPeriodEnd: string;
}

export const PAYMOB_HOST = "accept.paymob.com";
export const MAX_MANUAL_RECEIPT_JSON_RAW_BYTES = 180 * 1024;
export const MAX_API_JSON_BODY_BYTES = 256 * 1024;

function buildCatalog(): Readonly<Record<BillingProductKey, BillingProductSpec>> {
  const map = {} as Record<BillingProductKey, BillingProductSpec>;
  for (const plan of PLAN_CATALOG) {
    if (plan.id === "free" || plan.monthlySku === null || plan.annualSku === null) continue;
    const tier = plan.id as PaidPlanTier;
    const monthlyKey = plan.monthlySku as BillingProductKey;
    const annualKey = plan.annualSku as BillingProductKey;
    map[monthlyKey] = {
      sku: monthlyKey,
      mode: "subscription",
      planTier: tier,
      billingPeriod: "monthly",
      amountCents: plan.monthlyEgp * 100,
      currency: "EGP",
      creditGrant: plan.monthlyCredits,
      annualSavingsEgp: 0,
      requiresPaidSubscription: false,
      supportsManualReceipt: true,
      featured: plan.featured,
    };
    map[annualKey] = {
      sku: annualKey,
      mode: "subscription",
      planTier: tier,
      billingPeriod: "annual",
      amountCents: plan.annualEgp * 100,
      currency: "EGP",
      creditGrant: plan.monthlyCredits,
      annualSavingsEgp: plan.annualSavingsEgp,
      requiresPaidSubscription: false,
      supportsManualReceipt: true,
      featured: plan.featured,
    };
  }
  const topupKey = TOPUP_CATALOG.sku as BillingProductKey;
  map[topupKey] = {
    sku: topupKey,
    mode: "topup",
    planTier: null,
    billingPeriod: null,
    amountCents: TOPUP_CATALOG.priceEgp * 100,
    currency: "EGP",
    creditGrant: TOPUP_CATALOG.credits,
    annualSavingsEgp: 0,
    requiresPaidSubscription: TOPUP_CATALOG.requiresPaidSubscription,
    supportsManualReceipt: false,
    featured: false,
  };
  return Object.freeze(map);
}

export const BILLING_PRODUCTS: Readonly<Record<BillingProductKey, BillingProductSpec>> =
  buildCatalog();

export const SUBSCRIPTION_SKUS_BY_PERIOD: Readonly<
  Record<BillingPeriod, readonly BillingProductKey[]>
> = Object.freeze({
  monthly: ["creator_monthly", "pro_monthly", "studio_monthly"],
  annual: ["creator_annual", "pro_annual", "studio_annual"],
});

export function resolveProductKey(raw: string | null | undefined): BillingProductKey | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return Object.hasOwn(BILLING_PRODUCTS, trimmed) ? (trimmed as BillingProductKey) : null;
}

/** Matches `apps/edge-api/src/routes/billing/account-reader.ts` live paid predicate verbatim. */
export function hasLivePaidSubscription(
  sub: SubscriptionSummaryDto | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (sub === null || sub === undefined || !Number.isFinite(nowMs)) return false;
  if (sub.status !== "active" || sub.planTier === "free") return false;
  const endMs = Date.parse(sub.currentPeriodEnd);
  return Number.isFinite(endMs) && endMs > nowMs;
}

/** Strict origin validation rejecting userinfo, non-HTTPS, custom ports, and host spoofing. */
export function assertPaymobRedirectUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === PAYMOB_HOST &&
      parsed.username === "" &&
      parsed.password === "" &&
      parsed.port === ""
    );
  } catch {
    return false;
  }
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}
