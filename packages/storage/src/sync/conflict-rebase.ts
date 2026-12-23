import { type ClipId, nonNegativeFlicks, type TimelineOp } from "@muejam/sdk";
import { StorageError } from "../errors";
import type {
  ConflictResolution,
  ConflictResolutionMap,
  IKernelRebaseBridge,
  LocalPendingTx,
  RebaseConflict,
  RebaseConflictParams,
  RebaseResult,
  RemoteTxDelta,
} from "./rebase-types";

function extractTargetClipId(op: TimelineOp): ClipId | null {
  switch (op.op) {
    case "remove_clip":
    case "move_clip":
    case "trim_clip":
    case "split_clip":
    case "ripple_delete":
    case "set_transform":
    case "set_speed":
    case "set_anchor":
    case "set_caption_text":
    case "set_gain":
      return op.clipId;
    default:
      return null;
  }
}

function isDeleteOp(op: TimelineOp): boolean {
  return op.op === "remove_clip" || op.op === "ripple_delete";
}

function validateMonotonicRemoteDeltas(
  expectedRev: number,
  remoteDeltas: readonly RemoteTxDelta[],
): void {
  let cursor = expectedRev;
  for (const delta of remoteDeltas) {
    if (!Number.isSafeInteger(delta.rev) || delta.rev !== cursor + 1) {
      throw new StorageError(
        "SYNC_PROTOCOL_ERROR",
        `Non-monotonic remote delta rev ${delta.rev}; expected ${cursor + 1}.`,
      );
    }
    cursor = delta.rev;
  }
}

function replayRemoteDeltas(
  working: IKernelRebaseBridge,
  remoteDeltas: readonly RemoteTxDelta[],
): Map<string, TimelineOp[]> {
  const remoteOpsByClipId = new Map<string, TimelineOp[]>();
  for (const delta of remoteDeltas) {
    working.replayWalEnvelopeCbor(delta.envelopeCbor);
    for (const op of delta.ops) {
      const targetId = extractTargetClipId(op);
      if (targetId === null) continue;
      const list = remoteOpsByClipId.get(targetId);
      if (list === undefined) {
        remoteOpsByClipId.set(targetId, [op]);
      } else {
        list.push(op);
      }
    }
  }
  return remoteOpsByClipId;
}

function resolvePreOpStart(
  localShadow: IKernelRebaseBridge,
  localTx: LocalPendingTx,
  clipId: ClipId,
  fallback: number,
): number {
  return localShadow.getClipStartFlicks(clipId) ?? localTx.preTxClipStartFlicks[clipId] ?? fallback;
}

function translateSplitOp(
  working: IKernelRebaseBridge,
  localShadow: IKernelRebaseBridge,
  localTx: LocalPendingTx,
  op: Extract<TimelineOp, { readonly op: "split_clip" }>,
): TimelineOp {
  const currentStart = working.getClipStartFlicks(op.clipId);
  if (currentStart === null) {
    throw new StorageError("SYNC_CONFLICT", `Missing clip '${op.clipId}' during split rebase.`);
  }
  const preOpStart = resolvePreOpStart(localShadow, localTx, op.clipId, currentStart);
  const rebasedSplit = currentStart + (op.splitAtFlicks - preOpStart);
  if (!Number.isSafeInteger(rebasedSplit) || rebasedSplit < 0) {
    throw new StorageError(
      "SYNC_CONFLICT",
      `Rebased splitAtFlicks (${rebasedSplit}) out of bounds for clip '${op.clipId}'.`,
    );
  }
  return { ...op, splitAtFlicks: nonNegativeFlicks(rebasedSplit) };
}

function translateTrimOp(
  working: IKernelRebaseBridge,
  localShadow: IKernelRebaseBridge,
  localTx: LocalPendingTx,
  op: Extract<TimelineOp, { readonly op: "trim_clip" }>,
): TimelineOp {
  const currentStart = working.getClipStartFlicks(op.clipId);
  if (currentStart === null) {
    throw new StorageError("SYNC_CONFLICT", `Missing clip '${op.clipId}' during trim rebase.`);
  }
  const preOpStart = resolvePreOpStart(localShadow, localTx, op.clipId, currentStart);
  const rebasedStart = Math.max(0, currentStart + (op.startFlicks - preOpStart));
  if (!Number.isSafeInteger(rebasedStart)) {
    throw new StorageError(
      "SYNC_CONFLICT",
      `Rebased trim startFlicks (${rebasedStart}) out of bounds for clip '${op.clipId}'.`,
    );
  }
  return { ...op, startFlicks: nonNegativeFlicks(rebasedStart) };
}

function translateLocalOpByClipId(
  working: IKernelRebaseBridge,
  localShadow: IKernelRebaseBridge,
  localTx: LocalPendingTx,
  op: TimelineOp,
): TimelineOp {
  if (op.op === "split_clip") {
    return translateSplitOp(working, localShadow, localTx, op);
  }
  if (op.op === "trim_clip") {
    return translateTrimOp(working, localShadow, localTx, op);
  }
  return op;
}

function stepLocalShadow(
  localShadow: IKernelRebaseBridge,
  op: TimelineOp,
  orphanPolicyCode: number,
): void {
  try {
    localShadow.applyLocalOpByClipId(op);
    localShadow.reconcileAnchors(orphanPolicyCode);
  } catch {
    // Fallback to preTxClipStartFlicks if shadow cannot step an op independently.
  }
}

interface ReplayAccumulator {
  readonly working: IKernelRebaseBridge;
  readonly localShadow: IKernelRebaseBridge;
  readonly orphanPolicyCode: number;
  readonly remoteOpsByClipId: ReadonlyMap<string, readonly TimelineOp[]>;
  readonly resolutions: ConflictResolutionMap | undefined;
  readonly resurrectedClipIds: Set<string>;
  readonly locallyCreatedClipIds: Set<string>;
  readonly conflicts: RebaseConflict[];
  readonly rebasedEnvelopes: Uint8Array[];
  replayedOpCount: number;
}

function recordLocallyCreatedClip(acc: ReplayAccumulator, op: TimelineOp): void {
  if (op.op === "add_clip") {
    acc.locallyCreatedClipIds.add(op.clip.clipId);
  } else if (op.op === "split_clip") {
    acc.locallyCreatedClipIds.add(op.rightClipId);
  }
}

function handleDeletedOnRemote(
  acc: ReplayAccumulator,
  localTx: LocalPendingTx,
  op: TimelineOp,
  targetId: ClipId,
): void {
  if (isDeleteOp(op)) {
    return; // Idempotent: clip already deleted on remote.
  }
  if (acc.conflicts.length > 0 && acc.locallyCreatedClipIds.has(targetId)) {
    return; // Clip was created by an earlier local op deferred due to an earlier conflict.
  }
  const resolution = acc.resolutions?.[targetId];
  if (resolution === undefined) {
    acc.conflicts.push({
      clipId: targetId,
      reason: "deleted_on_remote",
      localTxId: localTx.tx.txId,
      localOp: op,
      remoteOpsForClip: acc.remoteOpsByClipId.get(targetId) ?? [],
    });
    return;
  }
  if (resolution.action === "keep_remote") {
    return;
  }
  if (resolution.action === "keep_local") {
    throw new StorageError(
      "SYNC_CONFLICT",
      `Conflict '${targetId}' (deleted_on_remote) cannot use keep_local; supply keep_remote or resurrect_local.`,
    );
  }
  if (
    resolution.clipSpec.clipId !== targetId ||
    resolution.clipSpec.trackId !== resolution.targetTrackId
  ) {
    throw new StorageError(
      "SYNC_CONFLICT",
      `resurrect_local clipSpec mismatch for '${targetId}' on track '${resolution.targetTrackId}'.`,
    );
  }
  acc.resurrectedClipIds.add(targetId);
  pushOpIfClean(acc, { op: "add_clip", clip: resolution.clipSpec });
  if (acc.conflicts.length === 0) {
    pushOpIfClean(acc, translateLocalOpByClipId(acc.working, acc.localShadow, localTx, op));
  }
}

function resolveConcurrentChoice(
  targetId: ClipId,
  resolution: ConflictResolution,
): "skip" | "apply" {
  if (resolution.action === "keep_remote") return "skip";
  if (resolution.action === "keep_local") return "apply";
  throw new StorageError(
    "SYNC_CONFLICT",
    `Conflict '${targetId}' (concurrent_clip_edit) does not accept resurrect_local.`,
  );
}

function pushOpIfClean(acc: ReplayAccumulator, op: TimelineOp): void {
  if (acc.conflicts.length === 0) {
    acc.rebasedEnvelopes.push(acc.working.applyLocalOpByClipId(op));
    acc.replayedOpCount += 1;
  }
}

function handleConcurrentEdit(
  acc: ReplayAccumulator,
  localTx: LocalPendingTx,
  op: TimelineOp,
  targetId: ClipId,
  remoteOps: readonly TimelineOp[],
): boolean {
  const resolution = acc.resolutions?.[targetId];
  if (resolution === undefined) {
    acc.conflicts.push({
      clipId: targetId,
      reason: "concurrent_clip_edit",
      localTxId: localTx.tx.txId,
      localOp: op,
      remoteOpsForClip: remoteOps,
    });
    return false;
  }
  return resolveConcurrentChoice(targetId, resolution) === "apply";
}

function replayOneLocalOp(acc: ReplayAccumulator, localTx: LocalPendingTx, op: TimelineOp): void {
  recordLocallyCreatedClip(acc, op);
  const targetId = extractTargetClipId(op);
  if (targetId === null) {
    pushOpIfClean(acc, op);
    return;
  }
  // Always check post-remote kernel state so CascadeDelete orphans are detected reliably!
  if (!acc.working.hasClip(targetId)) {
    handleDeletedOnRemote(acc, localTx, op, targetId);
    return;
  }
  const remoteOps = acc.remoteOpsByClipId.get(targetId);
  if (!acc.resurrectedClipIds.has(targetId) && remoteOps !== undefined && remoteOps.length > 0) {
    if (!handleConcurrentEdit(acc, localTx, op, targetId, remoteOps)) {
      return;
    }
  }
  pushOpIfClean(acc, translateLocalOpByClipId(acc.working, acc.localShadow, localTx, op));
}

/**
 * Pure HTTP `409 Conflict` operational rebase (`REQ-DATA-04`):
 * starts strictly from a clean `baseKernelAtExpectedRev`, replays remote deltas, replays
 * non-conflicting local ops strictly by `clip_id`, re-evaluates Eq. (3) ripple & anchors,
 * and surfaces structured 2-way conflicts without silently discarding user work.
 */
export function rebaseOnConflict(params: RebaseConflictParams): RebaseResult {
  if (params.baseKernelAtExpectedRev.snapshotRev() !== params.expectedRev) {
    throw new StorageError(
      "SYNC_PROTOCOL_ERROR",
      `baseKernelAtExpectedRev rev ${params.baseKernelAtExpectedRev.snapshotRev()} != expectedRev ${params.expectedRev}.`,
    );
  }
  validateMonotonicRemoteDeltas(params.expectedRev, params.remoteDeltas);

  const orphanPolicyCode = params.orphanPolicyCode ?? 0;
  const working = params.baseKernelAtExpectedRev.fork();
  const localShadow = params.baseKernelAtExpectedRev.fork();
  const remoteOpsByClipId = replayRemoteDeltas(working, params.remoteDeltas);
  const serverRev = working.snapshotRev();
  const postRemoteBaseKernel = working.fork();

  const acc: ReplayAccumulator = {
    working,
    localShadow,
    orphanPolicyCode,
    remoteOpsByClipId,
    resolutions: params.resolutions,
    resurrectedClipIds: new Set(),
    locallyCreatedClipIds: new Set(),
    conflicts: [],
    rebasedEnvelopes: [],
    replayedOpCount: 0,
  };

  for (const localTx of params.pendingLocalTxs) {
    for (const op of localTx.tx.ops) {
      replayOneLocalOp(acc, localTx, op);
      stepLocalShadow(acc.localShadow, op, acc.orphanPolicyCode);
    }
  }

  if (acc.conflicts.length > 0) {
    return {
      status: "conflicts_detected",
      serverRev,
      conflicts: acc.conflicts,
      neverDiscardedLocalTxs: params.pendingLocalTxs,
    };
  }

  const reconcileEnv = working.reconcileAnchors(params.orphanPolicyCode ?? 0);
  if (reconcileEnv !== null) {
    acc.rebasedEnvelopes.push(reconcileEnv);
  }

  return {
    status: "rebased",
    baseRev: serverRev,
    newRev: working.snapshotRev(),
    newDocHashHex: working.docHashHex(),
    rebasedEnvelopes: acc.rebasedEnvelopes,
    replayedOpCount: acc.replayedOpCount,
    rebasedKernel: working,
    postRemoteBaseKernel,
  };
}
