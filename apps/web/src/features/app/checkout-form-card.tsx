import { Button, Card, Field, Notice, Select, TextInput } from "@muejam/ui";
import { type FormEvent, useState } from "react";
import type { Locale } from "../i18n";
import { type CheckoutMessages, type CheckoutMethod, EGP_PLANS } from "./checkout-page-types";

export interface CheckoutFormCardProps {
  readonly locale: Locale;
  readonly initialPlan: string;
  readonly t: CheckoutMessages;
}

export function CheckoutFormCard({ locale, initialPlan, t }: CheckoutFormCardProps) {
  const [plan, setPlan] = useState(initialPlan);
  const [method, setMethod] = useState<CheckoutMethod>("paymob");
  const [walletPhone, setWalletPhone] = useState("");
  const [receiptRef, setReceiptRef] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (method === "manual_receipt" && receiptRef.trim().length === 0) {
      setStatusMessage(
        locale === "ar"
          ? "أدخل رقم مرجع التحويل أو الإيصال قبل المتابعة."
          : "Enter the transfer or receipt reference before continuing.",
      );
      return;
    }
    setStatusMessage(
      locale === "ar"
        ? "تم تجهيز جلسة الدفع بالجنيه المصري."
        : "Your EGP checkout session has been prepared.",
    );
  }

  return (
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
                {locale === "ar" ? item.labelAr : item.labelEn}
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
  );
}
