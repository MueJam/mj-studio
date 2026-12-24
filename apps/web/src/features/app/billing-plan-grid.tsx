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

export function BillingPlanGrid(props: { readonly onCheckout: (productKey: string) => void }) {
  return (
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
            onClick={() => props.onCheckout(plan.key)}
          >
            Checkout via Paymob
          </button>
        </article>
      ))}
    </div>
  );
}
