import type { getMessages, Locale } from "../i18n";

export type CheckoutMode = "checkout" | "payment-success" | "subscription";
export type CheckoutMethod = "paymob" | "central_pay" | "manual_receipt";

export interface CheckoutPageProps {
  readonly locale?: Locale;
  readonly mode?: CheckoutMode;
  readonly initialPlan?: string;
}

export type CheckoutMessages = ReturnType<typeof getMessages>["checkout"];

export const EGP_PLANS = [
  {
    key: "creator_monthly",
    labelEn: "Creator · 450 EGP / mo",
    labelAr: "صانع محتوى · 450 ج.م / شهر",
  },
  {
    key: "pro_monthly",
    labelEn: "Pro Studio · 1,100 EGP / mo",
    labelAr: "برو استوديو · 1,100 ج.م / شهر",
  },
  {
    key: "credits_pack",
    labelEn: "Top-up Credits · 250 EGP",
    labelAr: "باقة رصيد إضافي · 250 ج.م",
  },
] as const;

export function resolveHeaderCopy(
  mode: CheckoutMode,
  t: CheckoutMessages,
): { readonly title: string; readonly description: string } {
  if (mode === "payment-success") {
    return { title: t.successTitle, description: t.successDescription };
  }
  if (mode === "subscription") {
    return { title: t.subscriptionTitle, description: t.subscriptionDescription };
  }
  return { title: t.checkoutTitle, description: t.checkoutDescription };
}
