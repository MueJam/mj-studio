import type { TrackKind } from "@muejam/sdk";
import type { StudioMediaBinItem } from "../viewport/types";
import type { TimelineItemView } from "./types";

export type KernelTransportKind = "wasm" | "memory";

export class TimelineKernelError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "TimelineKernelError";
  }
}

export interface VideoClipInsertSpec {
  readonly trackId: string;
  readonly clipId: string;
  readonly assetSha256: string;
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly sourceInFlicks: number;
  readonly speed: number;
  readonly masterWidthPx: number;
  readonly masterHeightPx: number;
  readonly colorSpaceCode: number;
}

export interface AudioClipInsertSpec {
  readonly trackId: string;
  readonly clipId: string;
  readonly assetSha256: string;
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly sourceInFlicks: number;
  readonly speed: number;
  readonly sampleRateHz: number;
  readonly gainLinear: number;
  readonly roleCode: number;
}

export interface CaptionClipInsertSpec {
  readonly trackId: string;
  readonly clipId: string;
  readonly text: string;
  readonly fontFamily: string;
  readonly fontSizePx: number;
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly anchorParentId: string | null;
  readonly anchorSourcePtsFlicks: number;
}

export interface InsertClipBatchOp {
  readonly op: "insert_clip";
  readonly trackId: string;
  readonly trackKind: TrackKind;
  readonly item: TimelineItemView;
}

export interface InsertGapBatchOp {
  readonly op: "insert_gap";
  readonly trackId: string;
  readonly item: TimelineItemView;
}

export type InsertBatchOp = InsertClipBatchOp | InsertGapBatchOp;

export interface ReplaceTrackUpdate {
  readonly trackId: string;
  readonly trackKind: TrackKind;
  readonly items: readonly TimelineItemView[];
}

export interface ExtractAudioKernelOp {
  readonly sourceTrackId: string;
  readonly sourceClipId: string;
  readonly targetTrackId: string;
  readonly createTrack: boolean;
  readonly targetTrackLabel: string;
  readonly audioClip: TimelineItemView;
  readonly opsCbor: Uint8Array;
  readonly binItems: readonly StudioMediaBinItem[];
}

export interface TimelineKernelPort {
  readonly kind: KernelTransportKind;
  loadSnapshotCbor(bytes: Uint8Array): void;
  canonicalSnapshotCbor(): Uint8Array;
  snapshotRev(): number;
  docHashHex(): string;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  dispose(): void;
  addTrack(trackId: string, kindCode: number, name: string): void;
  removeTrack(trackId: string): void;
  setTrackState(
    trackId: string,
    muted: boolean | undefined,
    locked: boolean | undefined,
    hidden: boolean | undefined,
  ): void;
  insertVideoClip(spec: VideoClipInsertSpec): void;
  insertAudioClip(spec: AudioClipInsertSpec): void;
  insertCaptionClip(spec: CaptionClipInsertSpec): void;
  insertGap(trackId: string, gapId: string, startFlicks: number, durationFlicks: number): void;
  insertClipsBatch(ops: readonly InsertBatchOp[], binItems: readonly StudioMediaBinItem[]): void;
  replaceTracksBatch(
    updates: readonly ReplaceTrackUpdate[],
    binItems: readonly StudioMediaBinItem[],
  ): void;
  rippleDelete(trackId: string, itemId: string, policyCode: number): void;
  rippleMove(trackId: string, itemId: string, targetIndex: number, policyCode: number): void;
  rippleTrim(
    trackId: string,
    itemId: string,
    newDurationFlicks: number,
    newSourceInFlicks: number,
    policyCode: number,
  ): void;
  rippleSplit(
    trackId: string,
    itemId: string,
    splitAtFlicks: number,
    rightItemId: string,
    policyCode: number,
  ): void;
  replaceClipWithGap(trackId: string, clipId: string, gapId: string, policyCode: number): void;
  moveClipFree(
    clipId: string,
    targetTrackId: string,
    startFlicks: number,
    policyCode: number,
  ): void;
  trimClipFree(
    clipId: string,
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
    policyCode: number,
  ): void;
  splitClipFree(
    clipId: string,
    splitAtFlicks: number,
    rightClipId: string,
    policyCode: number,
  ): void;
  removeClipFree(clipId: string, policyCode: number): void;
  duplicateClip(
    clipId: string,
    newClipId: string,
    targetTrackId: string,
    startFlicks: number,
  ): void;
  setClipTransform(clipId: string, transformF64: readonly number[], fitModeCode: number): void;
  setClipSpeed(clipId: string, speedMultiplier: number): void;
  setClipGain(clipId: string, gainLinear: number, audioMuted: boolean | undefined): void;
  setClipCaptionText(clipId: string, text: string): void;
  setClipCaptionStyle(clipId: string, fontFamily: string, fontSizePx: number): void;
  setClipAnchor(clipId: string, parentClipId: string | null, sourcePtsFlicks: number): void;
  reconcileAnchors(policyCode: number): void;
  extractAudioBatch(spec: ExtractAudioKernelOp): void;
}
