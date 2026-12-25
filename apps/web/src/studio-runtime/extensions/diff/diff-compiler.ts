import { type DeltaBundle, validateDeltaBundle } from "@muejam/sdk";
import type { ReplaceTrackUpdate } from "../../timeline/kernel-types";
import type { TimelineViewModel } from "../../timeline/types";
import { createProjectionState, projectTimelineOp } from "./diff-op-projector";
import type { DiffPolicy, TimelineDiffPlan } from "./diff-types";
import { DEFAULT_DIFF_POLICY, evaluateBundleSpend } from "./spend-summary";

function computeDuration(tracks: TimelineViewModel["tracks"]): number {
  let max = 0;
  for (const track of tracks) {
    for (const item of track.items) max = Math.max(max, item.startFlicks + item.durationFlicks);
  }
  return max;
}

function resolveBlockedReason(
  stale: boolean,
  bundleRev: number,
  currentRev: number,
  opReason: string | null,
  policyReason: string | undefined,
): string | null {
  if (stale)
    return `Stale revision: bundle targets rev ${bundleRev}, timeline is at rev ${currentRev}.`;
  return opReason ?? policyReason ?? null;
}

function collectDirtyUpdates(
  dirtyIds: ReadonlySet<string>,
  tracks: TimelineViewModel["tracks"],
): ReplaceTrackUpdate[] {
  const updates: ReplaceTrackUpdate[] = [];
  for (const id of dirtyIds) {
    const track = tracks.find((t) => t.trackId === id);
    if (track !== undefined) {
      updates.push({ trackId: track.trackId, trackKind: track.kind, items: track.items });
    }
  }
  return updates;
}

function buildBlockedPlan(
  model: TimelineViewModel,
  currentRev: number,
  rawBundle: DeltaBundle,
  reason: string,
): TimelineDiffPlan {
  const baseRev = typeof rawBundle?.baseRev === "number" ? rawBundle.baseRev : -1;
  return {
    bundleId: typeof rawBundle?.bundleId === "string" ? rawBundle.bundleId : "invalid",
    baseRev,
    expectedNextRev: currentRev,
    mode: rawBundle?.mode === "propose" ? "propose" : "dry_run",
    stale: baseRev !== currentRev,
    rows: [],
    addedCount: 0,
    removedCount: 0,
    modifiedCount: 0,
    intentCount: 0,
    intents: [],
    estimatedCreditsTotal: 0,
    policyViolations: [{ code: "invalid_bundle", message: reason }],
    withinPolicy: false,
    blockedReason: reason,
    requiresSpendApproval: false,
    canCommit: false,
    previewTimeline: model,
    updates: [],
    hints: {},
  };
}

/**
 * Pure Visual Timeline Diff compiler (`REQ-AGT-03`).
 * Validates the untrusted `DeltaBundle`, recomputes spend from per-intent bounds,
 * projects all 18 `TimelineOp` variants onto a preview snapshot, and emits atomic updates.
 */
function safeValidateBundle(
  raw: unknown,
):
  | { readonly ok: true; readonly bundle: DeltaBundle }
  | { readonly ok: false; readonly reason: string } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "DeltaBundle must be a plain JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.transactions) || !Array.isArray(obj.generateIntents)) {
    return {
      ok: false,
      reason: "DeltaBundle must include transactions and generateIntents arrays.",
    };
  }
  try {
    const valid = validateDeltaBundle(raw as DeltaBundle);
    return valid.ok
      ? { ok: true, bundle: raw as DeltaBundle }
      : { ok: false, reason: valid.errors[0] ?? "Invalid bundle." };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "DeltaBundle failed validation.",
    };
  }
}

export function compileDeltaBundleDiff(
  model: TimelineViewModel,
  currentRev: number,
  rawBundle: DeltaBundle,
  policy: DiffPolicy = DEFAULT_DIFF_POLICY,
): TimelineDiffPlan {
  const checked = safeValidateBundle(rawBundle);
  if (!checked.ok) {
    return buildBlockedPlan(model, currentRev, rawBundle, checked.reason);
  }
  const bundle = checked.bundle;
  const stale = bundle.baseRev !== currentRev;
  const spend = evaluateBundleSpend(bundle, policy);
  const state = createProjectionState(model);
  let opIndex = 0;
  for (const tx of bundle.transactions) {
    for (const op of tx.ops) {
      projectTimelineOp(state, op, opIndex);
      opIndex += 1;
    }
  }
  const updates = collectDirtyUpdates(state.dirtyTrackIds, state.tracks);
  const blockedReason = resolveBlockedReason(
    stale,
    bundle.baseRev,
    currentRev,
    state.blockedReason,
    spend.policyViolations[0]?.message,
  );
  const canCommit =
    bundle.mode === "propose" && !stale && spend.withinPolicy && state.blockedReason === null;
  return {
    bundleId: bundle.bundleId,
    baseRev: bundle.baseRev,
    expectedNextRev: updates.length > 0 ? currentRev + 1 : currentRev,
    mode: bundle.mode,
    stale,
    rows: state.rows,
    addedCount: state.addedCount,
    removedCount: state.removedCount,
    modifiedCount: state.modifiedCount,
    intentCount: spend.intents.length,
    intents: spend.intents,
    estimatedCreditsTotal: spend.estimatedCreditsTotal,
    policyViolations: spend.policyViolations,
    withinPolicy: spend.withinPolicy,
    blockedReason,
    requiresSpendApproval: spend.estimatedCreditsTotal > 0,
    canCommit,
    previewTimeline: {
      ...model,
      tracks: state.tracks,
      durationFlicks: computeDuration(state.tracks),
    },
    updates,
    hints: state.hints,
    ...(state.recipeAspect !== undefined ? { recipeAspect: state.recipeAspect } : {}),
  };
}
