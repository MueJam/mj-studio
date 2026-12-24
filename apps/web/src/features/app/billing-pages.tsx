import { useEffect, useState } from "react";

const PLANS = [
  {
    key: "creator_monthly",
    name: "Creator Monthly",
    price: "499 EGP",
    credits: "250 credits / mo",
  },
  { key: "pro_monthly", name: "Pro Monthly", price: "999 EGP", credits: "750 credits / mo" },
  {
    key: "studio_monthly",
    name: "Studio Monthly",
    price: "1,999 EGP",
    credits: "1,800 credits / mo",
  },
  {
    key: "topup_200",
    name: "Top-Up Pack",
    price: "250 EGP",
    credits: "200 AI credits (paid plans)",
  },
] as const;

interface UsageSummary {
  readonly availableCredits: number;
  readonly reservedCredits: number;
  readonly planTier: string;
}

interface LedgerEntry {
  readonly id: string;
  readonly status: string;
  readonly deltaCredits: number;
  readonly provider: string;
  readonly createdAt: string;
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
      <div className="mjs-app__grid">
        {PLANS.map((plan) => (
          <article key={plan.key} className="mjs-app__card">
            <h2>{plan.name}</h2>
            <p>
              <strong>{plan.price}</strong>
            </p>
            <p className="mjs-app__muted">{plan.credits}</p>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void startCheckout(plan.key)}
            >
              Checkout via Paymob
            </button>
          </article>
        ))}
      </div>
      <h2>Credit Ledger</h2>
      <table className="mjs-app__table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Delta</th>
            <th>Provider</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {ledger.length === 0 ? (
            <tr>
              <td colSpan={4} className="mjs-app__muted">
                No ledger entries yet.
              </td>
            </tr>
          ) : (
            ledger.map((row) => (
              <tr key={row.id}>
                <td>{row.status}</td>
                <td>{row.deltaCredits > 0 ? `+${row.deltaCredits}` : row.deltaCredits}</td>
                <td>{row.provider}</td>
                <td>{row.createdAt.slice(0, 10)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}

export function BillingReturnPage({ outcome }: { readonly outcome: "success" | "cancel" }) {
  return (
    <section className="mjs-app__card">
      <h1>{outcome === "success" ? "Payment received" : "Payment cancelled"}</h1>
      <p className="mjs-app__muted">
        {outcome === "success"
          ? "Your credits will appear as soon as Paymob confirms the transaction webhook."
          : "No charges were made. You can pick a plan again at any time."}
      </p>
      <div className="mjs-app__row">
        <a href="/billing" className="btn btn--primary">
          Back to Billing
        </a>
        <a href="/projects" className="btn btn--secondary">
          Go to Projects
        </a>
      </div>
    </section>
  );
}
