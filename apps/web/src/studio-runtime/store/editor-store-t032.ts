import type { GenerateIntent } from "@muejam/sdk";
import type { SpendApprovalState, TimelineDiffPlan } from "../extensions/diff/diff-types";
import { StudioEditorStoreT031 } from "./editor-store-t031";

export type IntentDispatcher = (intents: readonly GenerateIntent[]) => Promise<void>;

function sumLiveCredits(intents: readonly GenerateIntent[]): number {
  let total = 0n;
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  for (const intent of intents) {
    if (!Number.isSafeInteger(intent.estimatedCreditsMax) || intent.estimatedCreditsMax < 0) {
      return Number.MAX_SAFE_INTEGER;
    }
    total += BigInt(intent.estimatedCreditsMax);
    if (total > maxSafe) return Number.MAX_SAFE_INTEGER;
  }
  return Number(total);
}

function hasLockedUpdateTrack(
  plan: TimelineDiffPlan,
  tracks: readonly {
    readonly trackId: string;
    readonly label: string;
    readonly locked?: boolean;
  }[],
): string | null {
  for (const update of plan.updates) {
    const liveTrack = tracks.find((t) => t.trackId === update.trackId);
    if (liveTrack?.locked === true) {
      return `Track "${liveTrack.label}" is locked — unlock before committing.`;
    }
  }
  return null;
}

/**
 * Pure store gate for `T-032` Visual Timeline Diff commits.
 * Uses strictly `import type` from `features/diff` so zero diff/validation code enters eager `studio-*.js`.
 */
export class StudioEditorStoreT032 extends StudioEditorStoreT031 {
  private verifyLivePlanGuards(
    plan: TimelineDiffPlan,
    approval: SpendApprovalState | undefined,
  ): string | null {
    if (plan.mode !== "propose") return "dry_run bundles cannot be committed.";
    if (!plan.withinPolicy || !plan.canCommit) {
      return plan.blockedReason ?? "Diff plan is blocked by policy or validation.";
    }
    if (plan.baseRev !== this.snapshot.timelineRev) {
      return `Stale revision: bundle targets rev ${plan.baseRev}, timeline is at rev ${this.snapshot.timelineRev}.`;
    }
    const lockedMsg = hasLockedUpdateTrack(plan, this.snapshot.project.timeline.tracks);
    if (lockedMsg !== null) return lockedMsg;
    const recomputed = sumLiveCredits(plan.intents);
    const approved = approval?.acknowledged === true && approval.maxApprovedCredits >= recomputed;
    if (recomputed > 0 && !approved) {
      return `Explicit spend approval required for up to ${recomputed} credits.`;
    }
    return null;
  }

  private async dispatchIntentsSafely(
    intents: readonly GenerateIntent[],
    dispatcher: IntentDispatcher | undefined,
  ): Promise<boolean> {
    if (intents.length === 0) return true;
    if (dispatcher === undefined) {
      const credits = sumLiveCredits(intents);
      this.setSnapshot({
        notice: {
          tone: "info",
          message: `Approved ${intents.length} AI intent(s) (up to ${credits} credits) — connect an AI gateway to execute.`,
        },
      });
      return true;
    }
    try {
      await dispatcher(intents);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to dispatch AI intents.";
      this.setSnapshot({ notice: { tone: "error", message } });
      return false;
    }
  }

  public async commitDiffPlanAction(
    plan: TimelineDiffPlan,
    approval?: SpendApprovalState,
    onDispatchIntents?: IntentDispatcher,
  ): Promise<boolean> {
    const error = this.verifyLivePlanGuards(plan, approval);
    if (error !== null) {
      this.setSnapshot({ notice: { tone: "error", message: error } });
      return false;
    }
    if (plan.updates.length > 0) {
      const ok = await this.applyRoughCutBatchAction(plan.updates, plan.hints, "code_mode_diff");
      if (!ok) return false;
    }
    return this.dispatchIntentsSafely(plan.intents, onDispatchIntents);
  }
}
