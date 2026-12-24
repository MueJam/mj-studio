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
