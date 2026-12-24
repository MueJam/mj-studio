import { useEffect, useState } from "react";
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

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/usage", { credentials: "same-origin" }),
      fetch("/api/usage/history", { credentials: "same-origin" }),
    ])
      .then(async ([uRes, hRes]) => {
        if (!active) return;
        if (uRes.ok) setUsage((await uRes.json()) as UsageSummary);
        if (hRes.ok) {
          const d = (await hRes.json()) as { entries?: LedgerEntry[] };
          setLedger(d.entries ?? []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function startCheckout(productKey: string) {
    setMessage(null);
    const body =
      method === "wallet"
        ? { productKey, paymentMethod: "wallet", walletPhone: walletPhone.trim() }
        : { productKey, paymentMethod: "card" };
    const res = await fetch("/api/payments/paymob", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
    });
    const loc = res.headers.get("location");
    if (res.status === 303 && loc !== null) {
      window.location.assign(loc);
      return;
    }
    setMessage(res.status === 401 ? "Please sign in first." : "Checkout could not be started.");
  }

  return (
    <section>
      <div className="mjs-app__header">
        <div>
          <h1>Billing &amp; Credits</h1>
          <p className="mjs-app__muted">Powered by Paymob (EGP cards &amp; mobile wallets).</p>
        </div>
        {usage !== null ? (
          <div className="mjs-app__notice">
            Plan: <strong>{usage.planTier}</strong> · Available:{" "}
            <strong>{usage.availableCredits}</strong> credits · Reserved:{" "}
            <strong>{usage.reservedCredits}</strong>
          </div>
        ) : null}
      </div>
      {message !== null ? (
        <p className="mjs-app__error" role="alert">
          {message}
        </p>
      ) : null}
      <div className="mjs-app__card">
        <div className="mjs-app__row">
          <label>
            <input
              type="radio"
              name="paymob-method"
              checked={method === "card"}
              onChange={() => setMethod("card")}
            />{" "}
            Card
          </label>
          <label>
            <input
              type="radio"
              name="paymob-method"
              checked={method === "wallet"}
              onChange={() => setMethod("wallet")}
            />{" "}
            Mobile Wallet
          </label>
          {method === "wallet" ? (
            <input
              type="tel"
              placeholder="01012345678"
              value={walletPhone}
              onChange={(e) => setWalletPhone(e.target.value)}
            />
          ) : null}
        </div>
      </div>
      <BillingPlanGrid onCheckout={(key) => void startCheckout(key)} />
      <h2>Credit Ledger</h2>
      <BillingLedgerTable ledger={ledger} />
    </section>
  );
}
