import type { ExecuteMode, GenerateIntent, GenerateIntentKind } from "@muejam/sdk";
import type { ReplaceTrackUpdate } from "../../timeline/kernel-types";
import type { TimelineItemView, TimelineViewModel } from "../../timeline/types";

export type DiffRowKind =
  | "add"
  | "remove"
  | "move"
  | "trim"
  | "split"
  | "ripple_delete"
  | "modify"
  | "track"
  | "recipe"
  | "generate_intent";

export type DiffRowSeverity = "info" | "warn" | "blocked";

export interface DiffPolicy {
  readonly maxIntentsPerExecution: number;
  readonly maxEstimatedCredits: number;
  readonly allowedIntentKinds: readonly GenerateIntentKind[];
}

export interface DiffPolicyViolation {
  readonly code:
    | "intent_count_exceeded"
    | "credits_exceeded"
    | "intent_kind_not_allowed"
    | "invalid_bundle";
  readonly message: string;
}

export interface TimelineDiffRow {
  readonly id: string;
  readonly kind: DiffRowKind;
  readonly trackId: string;
  readonly clipId?: string;
  readonly summary: string;
  readonly beforeRangeFlicks?: readonly [number, number];
  readonly afterRangeFlicks?: readonly [number, number];
  readonly opIndex: number;
  readonly estimatedCreditsMax?: number;
  readonly severity: DiffRowSeverity;
}

export interface SpendApprovalState {
  readonly acknowledged: boolean;
  readonly maxApprovedCredits: number;
}

export interface TimelineDiffPlan {
  readonly bundleId: string;
  readonly baseRev: number;
  readonly expectedNextRev: number;
  readonly mode: ExecuteMode;
  readonly stale: boolean;
  readonly rows: readonly TimelineDiffRow[];
  readonly addedCount: number;
  readonly removedCount: number;
  readonly modifiedCount: number;
  readonly intentCount: number;
  readonly intents: readonly GenerateIntent[];
  readonly estimatedCreditsTotal: number;
  readonly policyViolations: readonly DiffPolicyViolation[];
  readonly withinPolicy: boolean;
  readonly blockedReason: string | null;
  readonly requiresSpendApproval: boolean;
  readonly canCommit: boolean;
  readonly previewTimeline: TimelineViewModel;
  readonly updates: readonly ReplaceTrackUpdate[];
  readonly hints: Readonly<Record<string, Partial<TimelineItemView>>>;
  readonly recipeAspect?: "16:9" | "9:16" | "1:1" | "4:5";
}
