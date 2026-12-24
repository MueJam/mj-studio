import { Field, Notice, PageHeader, TextInput } from "@muejam/ui";
import { useEffect, useState } from "react";
import { checkoutFailureMessage, requestCheckout } from "./billing-checkout-client";
import { BillingLedgerTable, type LedgerEntry } from "./billing-ledger-table";
import { BillingPlanGrid } from "./billing-plan-grid";

interface UsageSummary {
  readonly availableCredits: number;
  readonly reservedCredits: number;
  readonly planTier: string;
}

export function BillingPage() {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [ledger, setLedger] = useState<readonly LedgerEntry[]>([]);
  const [method, setMethod] = useState<"card" | "wallet">("card");
  const [walletPhone, setWalletPhone] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/usage", { credentials: "same-origin" }),
      fetch("/api/usage/history", { credentials: "same-origin" }),
    ])
      .then(async ([usageRes, historyRes]) => {
        if (!active) return;
        if (usageRes.ok) setUsage((await usageRes.json()) as UsageSummary);
        if (historyRes.ok) {
          const data = (await historyRes.json()) as { entries?: LedgerEntry[] };
          setLedger(data.entries ?? []);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function startCheckout(productKey: string): Promise<void> {
    setMessage(null);
    if (method === "wallet" && walletPhone.trim().length === 0) {
      setMessage("Enter the mobile wallet number before continuing.");
      return;
    }
    setBusyKey(productKey);
    try {
      const location = await requestCheckout(productKey, method, walletPhone);
      if (location !== null) {
        window.location.assign(location);
        return;
      }
      setMessage(checkoutFailureMessage());
    } catch {
      setMessage("Could not reach the billing service. Try again.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Billing & credits"
        description="Choose a plan, review your credit balance and see every ledger entry. Payments are processed in EGP by Paymob."
        actions={
          usage !== null ? (
            <div className="mjs-app__card">
              <p className="mjs-app__muted">Current plan</p>
              <p>
                <strong>{usage.planTier}</strong>
              </p>
              <p className="mjs-app__muted">
                {usage.availableCredits} available · {usage.reservedCredits} reserved
              </p>
            </div>
          ) : undefined
        }
      />
      {message !== null ? <Notice tone="error">{message}</Notice> : null}
      <section className="mjs-app__card" aria-labelledby="payment-method-title">
        <h2 id="payment-method-title">Payment method</h2>
        <div className="mjs-app__row" role="radiogroup" aria-label="Payment method">
          <label className="mjs-app__row">
            <input
              type="radio"
              name="paymob-method"
              checked={method === "card"}
              onChange={() => setMethod("card")}
            />
            <span>Card</span>
          </label>
          <label className="mjs-app__row">
            <input
              type="radio"
              name="paymob-method"
              checked={method === "wallet"}
              onChange={() => setMethod("wallet")}
            />
            <span>Mobile wallet</span>
          </label>
        </div>
        {method === "wallet" ? (
          <Field label="Mobile wallet number" htmlFor="wallet-phone">
            <TextInput
              id="wallet-phone"
              name="walletPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="01012345678"
              value={walletPhone}
              onChange={(event) => setWalletPhone(event.target.value)}
            />
          </Field>
        ) : null}
        {busyKey !== null ? (
          <p className="mjs-app__muted" role="status">
            Opening secure Paymob checkout…
          </p>
        ) : null}
      </section>
      <BillingPlanGrid onCheckout={(key) => void startCheckout(key)} />
      <section className="mjs-app__card" aria-labelledby="ledger-title">
        <h2 id="ledger-title">Credit ledger</h2>
        <BillingLedgerTable ledger={ledger} />
      </section>
    </>
  );
}
