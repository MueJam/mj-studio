import { Card, PageHeader } from "@muejam/ui";

export function BillingReturnPage({ outcome }: { readonly outcome: "success" | "cancel" }) {
  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title={outcome === "success" ? "Payment received" : "Payment cancelled"}
        description={
          outcome === "success"
            ? "Your credits appear as soon as Paymob confirms the transaction webhook."
            : "No charges were made. You can pick a plan again at any time."
        }
      />
      <Card>
        <div className="mjs-app__row">
          <a href="/billing" className="btn btn--primary">
            Back to Billing
          </a>
          <a href="/projects" className="btn btn--secondary">
            Go to Projects
          </a>
        </div>
      </Card>
    </>
  );
}
