import { Card, CardHeader } from "@muejam/ui";

export const BILLING_PLANS = [
  {
    key: "creator_monthly",
    name: "Creator · Monthly",
    price: "EGP 499",
    cadence: "per month",
    credits: "250 AI credits / month",
  },
  {
    key: "creator_annual",
    name: "Creator · Annual",
    price: "EGP 4,990",
    cadence: "per year",
    credits: "250 AI credits / month · save EGP 998",
  },
  {
    key: "pro_monthly",
    name: "Pro · Monthly",
    price: "EGP 999",
    cadence: "per month",
    credits: "750 AI credits / month",
  },
  {
    key: "pro_annual",
    name: "Pro · Annual",
    price: "EGP 9,990",
    cadence: "per year",
    credits: "750 AI credits / month · save EGP 1,998",
  },
  {
    key: "studio_monthly",
    name: "Studio · Monthly",
    price: "EGP 1,999",
    cadence: "per month",
    credits: "1,800 AI credits / month",
  },
  {
    key: "studio_annual",
    name: "Studio · Annual",
    price: "EGP 19,990",
    cadence: "per year",
    credits: "1,800 AI credits / month · save EGP 3,998",
  },
  {
    key: "topup_200",
    name: "AI Credits Top-Up",
    price: "EGP 250",
    cadence: "one-time",
    credits: "200 credits · paid plans only",
  },
] as const;

export function BillingPlanGrid(props: { readonly onCheckout: (productKey: string) => void }) {
  return (
    <div className="mjs-app__grid">
      {BILLING_PLANS.map((plan) => (
        <Card key={plan.key}>
          <CardHeader title={plan.name} description={`${plan.price} · ${plan.cadence}`} />
          <p className="mjs-app__muted">{plan.credits}</p>
          <div className="mjs-app__row">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => props.onCheckout(plan.key)}
            >
              Checkout via Paymob
            </button>
          </div>
        </Card>
      ))}
    </div>
  );
}
