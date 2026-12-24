import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Notice,
  PageHeader,
  Select,
  TextInput,
} from "@muejam/ui";
import { type FormEvent, useState } from "react";
import { getLocaleDirection, getMessages, type Locale, localizeHref, useLocale } from "../i18n";

export type CheckoutMode = "checkout" | "payment-success" | "subscription";
export type CheckoutMethod = "paymob" | "central_pay" | "manual_receipt";

export interface CheckoutPageProps {
  readonly locale?: Locale;
  readonly mode?: CheckoutMode;
  readonly initialPlan?: string;
}

const EGP_PLANS = [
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

function resolveHeaderCopy(
  mode: CheckoutMode,
  t: ReturnType<typeof getMessages>["checkout"],
): { readonly title: string; readonly description: string } {
  if (mode === "payment-success") {
    return { title: t.successTitle, description: t.successDescription };
  }
  if (mode === "subscription") {
    return { title: t.subscriptionTitle, description: t.subscriptionDescription };
  }
  return { title: t.checkoutTitle, description: t.checkoutDescription };
}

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

  const [plan, setPlan] = useState(initialPlan);
  const [method, setMethod] = useState<CheckoutMethod>("paymob");
  const [walletPhone, setWalletPhone] = useState("");
  const [receiptRef, setReceiptRef] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (method === "manual_receipt" && receiptRef.trim().length === 0) {
      setStatusMessage(
        activeLocale === "ar"
          ? "أدخل رقم مرجع التحويل أو الإيصال قبل المتابعة."
          : "Enter the transfer or receipt reference before continuing.",
      );
      return;
    }
    setStatusMessage(
      activeLocale === "ar"
        ? "تم تجهيز جلسة الدفع بالجنيه المصري."
        : "Your EGP checkout session has been prepared.",
    );
  }

  return (
    <div dir={dir} lang={activeLocale} className="mjs-app-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader eyebrow={t.eyebrow} title={header.title} description={header.description} />
        {mode === "payment-success" ? (
          <Card>
            <CardHeader title={<Badge>EGP</Badge>} description={t.successDescription} />
            <div className="mjs-app__row">
              <a
                className="mj-btn"
                data-variant="primary"
                href={localizeHref(activeLocale, "/billing")}
              >
                {t.backToBilling}
              </a>
              <a
                className="mj-btn"
                data-variant="default"
                href={localizeHref(activeLocale, "/projects")}
              >
                {t.goToProjects}
              </a>
            </div>
          </Card>
        ) : (
          <Card>
            {statusMessage !== null ? <Notice tone="info">{statusMessage}</Notice> : null}
            <form onSubmit={handleSubmit} className="mjs-form">
              <Field label={t.planLabel} htmlFor="checkout-plan">
                <Select
                  id="checkout-plan"
                  name="plan"
                  value={plan}
                  onChange={(event) => setPlan(event.target.value)}
                >
                  {EGP_PLANS.map((item) => (
                    <option key={item.key} value={item.key}>
                      {activeLocale === "ar" ? item.labelAr : item.labelEn}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.methodLabel} htmlFor="checkout-method">
                <Select
                  id="checkout-method"
                  name="method"
                  value={method}
                  onChange={(event) => setMethod(event.target.value as CheckoutMethod)}
                >
                  <option value="paymob">{t.paymobLabel}</option>
                  <option value="central_pay">{t.centralPayLabel}</option>
                  <option value="manual_receipt">{t.manualReceiptLabel}</option>
                </Select>
              </Field>
              {method === "paymob" ? (
                <Field label={t.walletLabel} htmlFor="checkout-wallet">
                  <TextInput
                    id="checkout-wallet"
                    name="walletPhone"
                    type="tel"
                    inputMode="tel"
                    placeholder="01012345678"
                    value={walletPhone}
                    onChange={(event) => setWalletPhone(event.target.value)}
                  />
                </Field>
              ) : null}
              {method === "manual_receipt" ? (
                <Field label={t.receiptRefLabel} htmlFor="checkout-receipt">
                  <TextInput
                    id="checkout-receipt"
                    name="receiptRef"
                    type="text"
                    required
                    placeholder="TRX-2026-0001"
                    value={receiptRef}
                    onChange={(event) => setReceiptRef(event.target.value)}
                  />
                </Field>
              ) : null}
              <Button type="submit" variant="primary">
                {t.submitLabel}
              </Button>
            </form>
          </Card>
        )}
      </main>
    </div>
  );
}

export default CheckoutPage;
