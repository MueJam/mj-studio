import type {
  ClipId,
  ClipSpec,
  NonNegativeFlicks,
  TimelineOp,
  TrackId,
  Transaction,
  TransactionId,
} from "@muejam/sdk";
import type { IKernelBridge, ProjectId } from "../types";

/** Maximum consecutive HTTP 409 rebase retry cycles per sync attempt (`Power of 10`). */
export const MAX_REBASE_ATTEMPTS = 3;

/** Local pending transaction paired with its WAL CBOR bytes and per-tx pre-commit clip starts. */
export interface LocalPendingTx {
  readonly tx: Transaction;
  readonly envelopeCbor: Uint8Array;
  readonly preTxClipStartFlicks: Readonly<Record<string, NonNegativeFlicks>>;
}

/** Remote transaction delta fetched on HTTP 409 Conflict (`REQ-DATA-04`). */
export interface RemoteTxDelta {
  readonly rev: number;
  readonly txId: string;
  readonly envelopeCbor: Uint8Array;
  readonly ops: readonly TimelineOp[];
}

export type RebaseConflictReason = "concurrent_clip_edit" | "deleted_on_remote";

/** Structured 2-way conflict entry surfaced to the user (never silently discarding user edits). */
export interface RebaseConflict {
  readonly clipId: ClipId;
  readonly reason: RebaseConflictReason;
  readonly localTxId: TransactionId;
  readonly localOp: TimelineOp;
  readonly remoteOpsForClip: readonly TimelineOp[];
}

/** User/caller resolution policy for a detected conflict. */
export type ConflictResolution =
  | { readonly action: "keep_remote" }
  | { readonly action: "keep_local" }
  | {
      readonly action: "resurrect_local";
      readonly clipSpec: ClipSpec;
      readonly targetTrackId: TrackId;
    };

export type ConflictResolutionMap = Readonly<Record<string, ConflictResolution>>;

/** Extended kernel bridge supporting `fork()`, clip lookup, clip_id op replay, and Eq. 3 sync. */
export interface IKernelRebaseBridge extends IKernelBridge {
  fork(): IKernelRebaseBridge;
  hasClip(clipId: ClipId): boolean;
  getClipStartFlicks(clipId: ClipId): NonNegativeFlicks | null;
  applyLocalOpByClipId(op: TimelineOp): Uint8Array;
  reconcileAnchors(policyCode: number): Uint8Array | null;
}

export interface RebaseConflictParams {
  readonly baseKernelAtExpectedRev: IKernelRebaseBridge;
  readonly expectedRev: number;
  readonly remoteDeltas: readonly RemoteTxDelta[];
  readonly pendingLocalTxs: readonly LocalPendingTx[];
  readonly resolutions?: ConflictResolutionMap | undefined;
  readonly orphanPolicyCode?: number | undefined;
}

export type RebaseResult =
  | {
      readonly status: "rebased";
      readonly baseRev: number;
      readonly newRev: number;
      readonly newDocHashHex: string;
      readonly rebasedEnvelopes: readonly Uint8Array[];
      readonly replayedOpCount: number;
      readonly rebasedKernel: IKernelRebaseBridge;
      readonly postRemoteBaseKernel: IKernelRebaseBridge;
    }
  | {
      readonly status: "conflicts_detected";
      readonly serverRev: number;
      readonly conflicts: readonly RebaseConflict[];
      readonly neverDiscardedLocalTxs: readonly LocalPendingTx[];
    };

export type SyncPushResponse =
  | { readonly status: 200; readonly serverRev: number; readonly docHashHex: string }
  | {
      readonly status: 409;
      readonly serverRev: number;
      readonly remoteDeltas?: readonly RemoteTxDelta[] | undefined;
    };

/** Dependency-inverted HTTP CAS sync transport (`T-026`/`T-027` edge API seam). */
export interface ISyncTransport {
  pushTransactions(params: {
    readonly projectId: ProjectId;
    readonly expectedRev: number;
    readonly envelopes: readonly Uint8Array[];
  }): Promise<SyncPushResponse>;
  fetchDeltasSince(params: {
    readonly projectId: ProjectId;
    readonly sinceRev: number;
  }): Promise<readonly RemoteTxDelta[]>;
}

export type SyncOutcome =
  | {
      readonly status: "synced";
      readonly serverRev: number;
      readonly docHashHex: string;
    }
  | {
      readonly status: "rebased_and_pushed";
      readonly serverRev: number;
      readonly docHashHex: string;
      readonly rebasedEnvelopes: readonly Uint8Array[];
      readonly rebasedKernel: IKernelRebaseBridge;
    }
  | {
      readonly status: "conflicts_detected";
      readonly serverRev: number;
      readonly conflicts: readonly RebaseConflict[];
      readonly neverDiscardedLocalTxs: readonly LocalPendingTx[];
    };
