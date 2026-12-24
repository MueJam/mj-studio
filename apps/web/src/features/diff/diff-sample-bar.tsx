import type { DeltaBundle } from "@muejam/sdk";
import type { TimelineViewModel } from "../timeline/types";
import {
  buildSampleInjectionBundle,
  buildSamplePaidProposalBundle,
  buildSampleRoughCutBundle,
} from "./diff-samples";

export function DiffSampleBar(p: {
  readonly model: TimelineViewModel;
  readonly currentRev: number;
  readonly onLoad: (b: DeltaBundle) => void;
}) {
  return (
    <div className="studio-diff__samples">
      <button
        type="button"
        className="studio-recipes__btn"
        data-testid="diff-sample-roughcut"
        onClick={() => p.onLoad(buildSampleRoughCutBundle(p.model, p.currentRev))}
      >
        Rough-Cut
      </button>
      <button
        type="button"
        className="studio-recipes__btn"
        data-testid="diff-sample-paid"
        onClick={() => p.onLoad(buildSamplePaidProposalBundle(p.model, p.currentRev))}
      >
        Paid AI (50 cr)
      </button>
      <button
        type="button"
        className="studio-recipes__btn"
        data-testid="diff-sample-injection"
        onClick={() => p.onLoad(buildSampleInjectionBundle(p.model, p.currentRev))}
      >
        500-Intent Attack
      </button>
    </div>
  );
}
