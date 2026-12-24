import type { StudioMediaBinItem } from "../viewport/types";
import type {
  AudioClipInsertSpec,
  CaptionClipInsertSpec,
  ExtractAudioKernelOp,
  InsertBatchOp,
  ReplaceTrackUpdate,
  TimelineKernelPort,
  VideoClipInsertSpec,
} from "./kernel-types";
import { TimelineKernelError } from "./kernel-types";
import { materializeClipItem } from "./materialize";
import {
  duplicateClipOp,
  moveClipFreeOp,
  removeClipFreeOp,
  splitClipFreeOp,
  trimClipFreeOp,
} from "./memory/free-ops";
import {
  assertAlive,
  canonicalStateCbor,
  cloneModel,
  createKernelState,
  findClipLocation,
  insertDraftItem,
  type KernelState,
  loadSnapshotState,
  mutateState,
  requireTrack,
  requireUnlocked,
  stateDocHashHex,
} from "./memory/kernel-state";
import {
  reconcileAnchorsOp,
  setClipAnchorOp,
  setClipCaptionStyleOp,
  setClipCaptionTextOp,
  setClipGainOp,
  setClipSpeedOp,
  setClipTransformOp,
} from "./memory/prop-ops";
import {
  replaceClipWithGapOp,
  rippleDeleteOp,
  rippleMoveOp,
  rippleSplitOp,
  rippleTrimOp,
} from "./memory/ripple-ops";
import {
  addTrackOp,
  insertAudioClipOp,
  insertCaptionClipOp,
  insertClipsBatchOp,
  insertGapOp,
  insertVideoClipOp,
  removeTrackOp,
  replaceTracksBatchOp,
  setTrackStateOp,
} from "./memory/track-ops";

function assertNotDisposed(state: KernelState): void {
  if (state.disposed) throw new TimelineKernelError("Kernel port is disposed.");
}

export class MemoryTimelineKernelPort implements TimelineKernelPort {
  public readonly kind = "memory" as const;
  private readonly state: KernelState = createKernelState();

  public loadSnapshotCbor(bytes: Uint8Array): void {
    loadSnapshotState(this.state, bytes);
  }

  public canonicalSnapshotCbor(): Uint8Array {
    return canonicalStateCbor(this.state);
  }

  public snapshotRev(): number {
    return this.state.rev;
  }

  public docHashHex(): string {
    return stateDocHashHex(this.state);
  }

  public undo(): boolean {
    assertNotDisposed(this.state);
    const previous = this.state.history.pop();
    if (previous === undefined) return false;
    this.state.redoStack.push(cloneModel(this.state.model));
    this.state.model = previous;
    this.state.rev = Math.max(0, this.state.rev - 1);
    return true;
  }

  public redo(): boolean {
    assertNotDisposed(this.state);
    const next = this.state.redoStack.pop();
    if (next === undefined) return false;
    this.state.history.push(cloneModel(this.state.model));
    this.state.model = next;
    this.state.rev += 1;
    return true;
  }

  public canUndo(): boolean {
    return this.state.history.length > 0;
  }

  public canRedo(): boolean {
    return this.state.redoStack.length > 0;
  }

  public dispose(): void {
    this.state.disposed = true;
  }

  public addTrack(trackId: string, kindCode: number, name: string): void {
    addTrackOp(this.state, trackId, kindCode, name);
  }

  public removeTrack(trackId: string): void {
    removeTrackOp(this.state, trackId);
  }

  public setTrackState(
    trackId: string,
    muted: boolean | undefined,
    locked: boolean | undefined,
    hidden: boolean | undefined,
  ): void {
    setTrackStateOp(this.state, trackId, muted, locked, hidden);
  }

  public insertVideoClip(spec: VideoClipInsertSpec): void {
    insertVideoClipOp(this.state, spec);
  }

  public insertAudioClip(spec: AudioClipInsertSpec): void {
    insertAudioClipOp(this.state, spec);
  }

  public insertCaptionClip(spec: CaptionClipInsertSpec): void {
    insertCaptionClipOp(this.state, spec);
  }

  public insertGap(
    trackId: string,
    gapId: string,
    startFlicks: number,
    durationFlicks: number,
  ): void {
    insertGapOp(this.state, trackId, gapId, startFlicks, durationFlicks);
  }

  public insertClipsBatch(
    ops: readonly InsertBatchOp[],
    binItems: readonly StudioMediaBinItem[],
  ): void {
    insertClipsBatchOp(this.state, ops, binItems);
  }

  public replaceTracksBatch(
    updates: readonly ReplaceTrackUpdate[],
    binItems: readonly StudioMediaBinItem[],
  ): void {
    replaceTracksBatchOp(this.state, updates, binItems);
  }

  public rippleDelete(trackId: string, itemId: string, policyCode: number): void {
    rippleDeleteOp(this.state, trackId, itemId, policyCode);
  }

  public rippleMove(
    trackId: string,
    itemId: string,
    targetIndex: number,
    policyCode: number,
  ): void {
    rippleMoveOp(this.state, trackId, itemId, targetIndex, policyCode);
  }

  public rippleTrim(
    trackId: string,
    itemId: string,
    newDurationFlicks: number,
    newSourceInFlicks: number,
    policyCode: number,
  ): void {
    rippleTrimOp(this.state, trackId, itemId, newDurationFlicks, newSourceInFlicks, policyCode);
  }

  public rippleSplit(
    trackId: string,
    itemId: string,
    splitAtFlicks: number,
    rightItemId: string,
    policyCode: number,
  ): void {
    rippleSplitOp(this.state, trackId, itemId, splitAtFlicks, rightItemId, policyCode);
  }

  public replaceClipWithGap(
    trackId: string,
    clipId: string,
    gapId: string,
    policyCode: number,
  ): void {
    replaceClipWithGapOp(this.state, trackId, clipId, gapId, policyCode);
  }

  public moveClipFree(
    clipId: string,
    targetTrackId: string,
    startFlicks: number,
    policyCode: number,
  ): void {
    moveClipFreeOp(this.state, clipId, targetTrackId, startFlicks, policyCode);
  }

  public trimClipFree(
    clipId: string,
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
    policyCode: number,
  ): void {
    trimClipFreeOp(this.state, clipId, startFlicks, durationFlicks, sourceInFlicks, policyCode);
  }

  public splitClipFree(
    clipId: string,
    splitAtFlicks: number,
    rightClipId: string,
    policyCode: number,
  ): void {
    splitClipFreeOp(this.state, clipId, splitAtFlicks, rightClipId, policyCode);
  }

  public removeClipFree(clipId: string, policyCode: number): void {
    removeClipFreeOp(this.state, clipId, policyCode);
  }

  public duplicateClip(
    clipId: string,
    newClipId: string,
    targetTrackId: string,
    startFlicks: number,
  ): void {
    duplicateClipOp(this.state, clipId, newClipId, targetTrackId, startFlicks);
  }

  public setClipTransform(
    clipId: string,
    transformF64: readonly number[],
    fitModeCode: number,
  ): void {
    setClipTransformOp(this.state, clipId, transformF64, fitModeCode);
  }

  public setClipSpeed(clipId: string, speedMultiplier: number): void {
    setClipSpeedOp(this.state, clipId, speedMultiplier);
  }

  public setClipGain(clipId: string, gainLinear: number, audioMuted: boolean | undefined): void {
    setClipGainOp(this.state, clipId, gainLinear, audioMuted);
  }

  public setClipCaptionText(clipId: string, text: string): void {
    setClipCaptionTextOp(this.state, clipId, text);
  }

  public setClipCaptionStyle(clipId: string, fontFamily: string, fontSizePx: number): void {
    setClipCaptionStyleOp(this.state, clipId, fontFamily, fontSizePx);
  }

  public setClipAnchor(clipId: string, parentClipId: string | null, sourcePtsFlicks: number): void {
    setClipAnchorOp(this.state, clipId, parentClipId, sourcePtsFlicks);
  }

  public reconcileAnchors(policyCode: number): void {
    reconcileAnchorsOp(this.state, policyCode);
  }

  public extractAudioBatch(spec: ExtractAudioKernelOp): void {
    mutateState(this.state, "extract_audio", (draft) => {
      const source = findClipLocation(draft, spec.sourceClipId);
      if (source === undefined || source.item.kind !== "clip") {
        throw new TimelineKernelError("source clip not found for extract_audio");
      }
      requireUnlocked(source.track);
      if (source.item.mediaKind !== "video") {
        throw new TimelineKernelError("extract_audio requires a video clip");
      }
      source.item.hasEmbeddedAudio = false;
      source.item.audioMuted = true;
      source.item.gainLinear = 0;
      const targetTrack = ensureTargetAudioTrack(draft, spec);
      const materialized = materializeClipItem(
        spec.audioClip,
        {
          trackId: targetTrack.trackId,
          kind: targetTrack.kind,
          label: targetTrack.label,
          items: [],
        },
        spec.binItems,
      );
      const { peaks, ...rest } = materialized;
      insertDraftItem(draft, targetTrack.trackId, {
        ...rest,
        ...(peaks !== undefined ? { peaks: [...peaks] } : {}),
      });
    });
  }
}

function ensureTargetAudioTrack(
  draft: Parameters<typeof requireTrack>[0],
  spec: ExtractAudioKernelOp,
) {
  if (spec.createTrack) {
    if (draft.tracks.some((track) => track.trackId === spec.targetTrackId)) {
      throw new TimelineKernelError("duplicate track id in timeline");
    }
    draft.tracks.push({
      trackId: spec.targetTrackId,
      kind: "audio",
      label: spec.targetTrackLabel,
      muted: false,
      locked: false,
      hidden: false,
      items: [],
    });
  }
  const targetTrack = requireTrack(draft, spec.targetTrackId);
  requireUnlocked(targetTrack);
  return targetTrack;
}

export { assertAlive };
