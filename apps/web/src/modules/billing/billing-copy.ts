import type { Locale } from "../../lib/locale";
import { BILLING_COPY_AR } from "./billing-copy-ar";
import { BILLING_COPY_EN, type BillingCopy } from "./billing-copy-en";

export type { BillingCopy };

export function getBillingCopy(locale: Locale): BillingCopy {
  return locale === "ar" ? BILLING_COPY_AR : BILLING_COPY_EN;
}

export function planTierLabel(tier: string, copy: BillingCopy): string {
  switch (tier) {
    case "creator":
      return copy.planCreator;
    case "pro":
      return copy.planPro;
    case "studio":
      return copy.planStudio;
    default:
      return tier;
  }
}
