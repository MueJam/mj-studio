import type { SpendApprovalState, TimelineDiffPlan } from "./diff-types";
import { formatCreditsLabel } from "./spend-summary";

export interface DiffSpendGateProps {
  readonly plan: TimelineDiffPlan;
  readonly approval: SpendApprovalState;
  readonly onApprovalChange: (next: SpendApprovalState) => void;
}

export function DiffSpendGate({ plan, approval, onApprovalChange }: DiffSpendGateProps) {
  if (plan.intentCount === 0) return null;
  const blocked = !plan.withinPolicy;
  const previewIntents = plan.intents.slice(0, 12);
  const extra = plan.intents.length - previewIntents.length;
  return (
    <section
      className="studio-diff__spend"
      data-testid="diff-spend-gate"
      data-blocked={blocked ? "true" : "false"}
      aria-label="AI spend approval"
    >
      <strong>
        GenerateIntent Firewall ({plan.intentCount} ·{" "}
        {formatCreditsLabel(plan.estimatedCreditsTotal)} max)
      </strong>
      {plan.policyViolations.map((v) => (
        <p key={v.code + v.message} className="studio-diff__alert" role="alert">
          {v.message}
        </p>
      ))}
      <ul className="studio-diff__intent-list">
        {previewIntents.map((intent) => (
          <li key={intent.intentId}>
            {intent.kind} · {intent.estimatedCreditsMax} cr · {intent.prompt.slice(0, 48)}
          </li>
        ))}
        {extra > 0 ? <li>…and {extra} more intents</li> : null}
      </ul>
      {plan.requiresSpendApproval && !blocked && plan.mode === "propose" ? (
        <label className="studio-insp-check">
          <input
            type="checkbox"
            checked={approval.acknowledged}
            data-testid="diff-spend-approve-checkbox"
            onChange={(e) =>
              onApprovalChange({
                acknowledged: e.target.checked,
                maxApprovedCredits: e.target.checked ? plan.estimatedCreditsTotal : 0,
              })
            }
          />
          <span>I approve up to {formatCreditsLabel(plan.estimatedCreditsTotal)} for dispatch</span>
        </label>
      ) : null}
    </section>
  );
}
