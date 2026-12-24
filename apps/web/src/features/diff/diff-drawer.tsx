import type { DeltaBundle } from "@muejam/sdk";
import { useEffect, useMemo, useState } from "react";
import type { TimelineViewModel } from "../timeline/types";
import { compileDeltaBundleDiff } from "./diff-compiler";
import { DiffJsonInput } from "./diff-json-input";
import { DiffMiniTimeline } from "./diff-mini-timeline";
import { DiffRowList } from "./diff-row-list";
import { DiffSampleBar } from "./diff-sample-bar";
import { buildSampleRoughCutBundle } from "./diff-samples";
import { DiffSpendGate } from "./diff-spend-gate";
import { DiffSummaryBar } from "./diff-summary-bar";
import type { SpendApprovalState, TimelineDiffPlan } from "./diff-types";

export interface DiffDrawerProps {
  readonly model: TimelineViewModel;
  readonly currentRev: number;
  readonly onCommit: (plan: TimelineDiffPlan, approval: SpendApprovalState) => Promise<boolean>;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onClose: () => void;
}

const EMPTY_APPROVAL: SpendApprovalState = { acknowledged: false, maxApprovedCredits: 0 };

export default function DiffDrawer(p: DiffDrawerProps) {
  const [bundle, setBundle] = useState<DeltaBundle>(() =>
    buildSampleRoughCutBundle(p.model, p.currentRev),
  );
  const [approval, setApproval] = useState<SpendApprovalState>(EMPTY_APPROVAL);
  const [submitting, setSubmitting] = useState(false);
  const plan = useMemo(
    () => compileDeltaBundleDiff(p.model, p.currentRev, bundle),
    [p.model, p.currentRev, bundle],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") p.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p.onClose]);

  const loadSample = (next: DeltaBundle) => {
    setApproval(EMPTY_APPROVAL);
    setBundle(next);
  };
  const needsSpend =
    plan.requiresSpendApproval &&
    (!approval.acknowledged || approval.maxApprovedCredits < plan.estimatedCreditsTotal);
  const approveBlocked = submitting || !plan.canCommit || needsSpend;
  const handleCommit = async () => {
    setSubmitting(true);
    try {
      if (await p.onCommit(plan, approval)) p.onClose();
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="studio-diff-backdrop" data-testid="diff-drawer-backdrop">
      <aside
        className="studio-diff-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Visual Timeline Diff"
        data-testid="diff-drawer"
      >
        <header className="studio-diff__header">
          <div>
            <h2 className="studio-diff__title">Visual Timeline Diff</h2>
            <div className="studio-diff__meta">
              <span
                className="studio-diff__badge"
                data-tone={plan.withinPolicy ? plan.mode : "blocked"}
              >
                {plan.mode}
              </span>
              <span className="studio-diff__badge">rev {plan.baseRev}</span>
              <span>{plan.bundleId}</span>
            </div>
          </div>
          <button type="button" className="studio-recipes__btn" onClick={p.onClose}>
            Close
          </button>
        </header>
        <div className="studio-diff__body">
          <DiffSampleBar model={p.model} currentRev={p.currentRev} onLoad={loadSample} />
          {plan.blockedReason !== null ? (
            <p className="studio-diff__alert" role="alert" data-testid="diff-blocked-reason">
              {plan.blockedReason}
            </p>
          ) : null}
          <DiffSummaryBar plan={plan} />
          <DiffMiniTimeline plan={plan} />
          <DiffSpendGate plan={plan} approval={approval} onApprovalChange={setApproval} />
          <DiffRowList
            rows={plan.rows}
            fpsNum={p.model.fpsNum}
            fpsDen={p.model.fpsDen}
            onSeekFlicks={p.onSeekFlicks}
          />
          <DiffJsonInput onLoadBundle={loadSample} />
        </div>
        <footer className="studio-diff__footer">
          <button type="button" className="studio-recipes__btn" onClick={p.onClose}>
            Reject
          </button>
          <button
            type="button"
            className="studio-diff__cta"
            data-testid="diff-commit-btn"
            disabled={approveBlocked}
            onClick={() => void handleCommit()}
          >
            {plan.requiresSpendApproval ? "Approve Spend & Commit" : "Approve & Commit"}
          </button>
        </footer>
      </aside>
    </div>
  );
}
