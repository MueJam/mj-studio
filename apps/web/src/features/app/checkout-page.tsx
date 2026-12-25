import { PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, useLocale } from "../i18n";
import { CheckoutFormCard } from "./checkout-form-card";
import {
  type CheckoutMode,
  type CheckoutPageProps,
  resolveHeaderCopy,
} from "./checkout-page-types";
import { CheckoutSuccessCard } from "./checkout-success-card";

export type {
  CheckoutMethod,
  CheckoutMode,
  CheckoutPageProps,
} from "./checkout-page-types";

export function CheckoutPage({
  locale,
  mode = "checkout",
  initialPlan = "creator_monthly",
}: CheckoutPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale).checkout;
  const header = resolveHeaderCopy(mode, t);

  return (
    <div dir={dir} lang={activeLocale} className="mjs-app-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader eyebrow={t.eyebrow} title={header.title} description={header.description} />
        {mode === "payment-success" ? (
          <CheckoutSuccessCard locale={activeLocale} t={t} />
        ) : (
          <CheckoutFormCard locale={activeLocale} initialPlan={initialPlan} t={t} />
        )}
      </main>
    </div>
  );
}

export default CheckoutPage;
