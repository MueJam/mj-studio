import type { TimelineDiffPlan } from "./diff-types";
import { formatCreditsLabel } from "./spend-summary";

export function DiffSummaryBar({ plan }: { readonly plan: TimelineDiffPlan }) {
  return (
    <div
      className="studio-diff__summary"
      data-testid="diff-summary-bar"
      data-mode={plan.mode}
      data-can-commit={plan.canCommit ? "true" : "false"}
    >
      <div className="studio-diff__stat">
        <strong data-testid="diff-added-count">+{plan.addedCount}</strong>
        <span>Added</span>
      </div>
      <div className="studio-diff__stat">
        <strong data-testid="diff-removed-count">−{plan.removedCount}</strong>
        <span>Removed</span>
      </div>
      <div className="studio-diff__stat">
        <strong data-testid="diff-modified-count">~{plan.modifiedCount}</strong>
        <span>Modified</span>
      </div>
      <div className="studio-diff__stat">
        <strong data-testid="diff-intent-count">{plan.intentCount}</strong>
        <span>AI Intents</span>
      </div>
      <div className="studio-diff__stat">
        <strong data-testid="diff-credits-total">{plan.estimatedCreditsTotal}</strong>
        <span>{formatCreditsLabel(plan.estimatedCreditsTotal).replace(/^\S+\s+/, "")}</span>
      </div>
    </div>
  );
}
