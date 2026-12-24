import type { StudioMediaBinItem } from "../viewport/types";
import { encodeInsertOpsCbor, encodeReplaceTracksBatchCbor } from "./cbor-snapshot";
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
import type { WasmGlueModule, WasmKernelConstructor, WasmKernelHandle } from "./wasm-kernel-handle";

export type { WasmGlueModule, WasmKernelConstructor, WasmKernelHandle } from "./wasm-kernel-handle";

function invoke<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new TimelineKernelError(message);
  }
}

export class WasmTimelineKernelPort implements TimelineKernelPort {
  public readonly kind = "wasm" as const;
  private readonly Kernel: WasmKernelConstructor;
  private kernel: WasmKernelHandle;

  public constructor(glue: WasmGlueModule) {
    this.Kernel = glue.WasmTimelineKernel;
    this.kernel = invoke(() => new this.Kernel(1920, 1080, 30, 1, 0, 48_000));
  }

  public loadSnapshotCbor(bytes: Uint8Array): void {
    const next = invoke(() => this.Kernel.from_snapshot_cbor(bytes));
    this.kernel.free();
    this.kernel = next;
  }

  public canonicalSnapshotCbor(): Uint8Array {
    return invoke(() => this.kernel.canonical_snapshot_cbor());
  }

  public snapshotRev(): number {
    return invoke(() => this.kernel.snapshot_rev());
  }

  public docHashHex(): string {
    return invoke(() => this.kernel.doc_hash_hex());
  }

  public undo(): boolean {
    return invoke(() => this.kernel.undo());
  }

  public redo(): boolean {
    return invoke(() => this.kernel.redo());
  }

  public canUndo(): boolean {
    return invoke(() => this.kernel.can_undo());
  }

  public canRedo(): boolean {
    return invoke(() => this.kernel.can_redo());
  }

  public dispose(): void {
    this.kernel.free();
  }

  public addTrack(trackId: string, kindCode: number, name: string): void {
    invoke(() => this.kernel.add_track(trackId, kindCode, name));
  }

  public removeTrack(trackId: string): void {
    invoke(() => this.kernel.remove_track(trackId));
  }

  public setTrackState(
    trackId: string,
    muted: boolean | undefined,
    locked: boolean | undefined,
    hidden: boolean | undefined,
  ): void {
    invoke(() =>
      this.kernel.set_track_state(
        trackId,
        muted ?? undefined,
        locked ?? undefined,
        hidden ?? undefined,
      ),
    );
  }

  public insertVideoClip(spec: VideoClipInsertSpec): void {
    invoke(() =>
      this.kernel.insert_video_clip(
        spec.trackId,
        spec.clipId,
        spec.assetSha256,
        spec.startFlicks,
        spec.durationFlicks,
        spec.sourceInFlicks,
        spec.speed,
        spec.masterWidthPx,
        spec.masterHeightPx,
        spec.colorSpaceCode,
      ),
    );
  }

  public insertAudioClip(spec: AudioClipInsertSpec): void {
    invoke(() =>
      this.kernel.insert_audio_clip(
        spec.trackId,
        spec.clipId,
        spec.assetSha256,
        spec.startFlicks,
        spec.durationFlicks,
        spec.sourceInFlicks,
        spec.speed,
        spec.sampleRateHz,
        spec.gainLinear,
        spec.roleCode,
      ),
    );
  }

  public insertCaptionClip(spec: CaptionClipInsertSpec): void {
    invoke(() =>
      this.kernel.insert_caption_clip(
        spec.trackId,
        spec.clipId,
        spec.text,
        spec.fontFamily,
        spec.fontSizePx,
        spec.startFlicks,
        spec.durationFlicks,
        spec.anchorParentId ?? undefined,
        spec.anchorSourcePtsFlicks,
      ),
    );
  }

  public insertGap(
    trackId: string,
    gapId: string,
    startFlicks: number,
    durationFlicks: number,
  ): void {
    invoke(() => this.kernel.insert_gap(trackId, gapId, startFlicks, durationFlicks));
  }

  public insertClipsBatch(
    ops: readonly InsertBatchOp[],
    binItems: readonly StudioMediaBinItem[],
  ): void {
    const bytes = encodeInsertOpsCbor(
      ops.map((op) =>
        op.op === "insert_gap"
          ? { op: "insert_gap" as const, trackId: op.trackId, item: op.item }
          : {
              op: "insert_clip" as const,
              trackId: op.trackId,
              trackKind: op.trackKind,
              item: op.item,
            },
      ),
      binItems,
    );
    invoke(() => this.kernel.apply_command_cbor(bytes));
  }

  public replaceTracksBatch(
    updates: readonly ReplaceTrackUpdate[],
    binItems: readonly StudioMediaBinItem[],
  ): void {
    const bytes = encodeReplaceTracksBatchCbor(updates, binItems);
    invoke(() => this.kernel.apply_command_cbor(bytes));
  }

  public rippleDelete(trackId: string, itemId: string, policyCode: number): void {
    invoke(() => this.kernel.ripple_delete(trackId, itemId, policyCode));
  }

  public rippleMove(
    trackId: string,
    itemId: string,
    targetIndex: number,
    policyCode: number,
  ): void {
    invoke(() => this.kernel.ripple_move(trackId, itemId, targetIndex, policyCode));
  }

  public rippleTrim(
    trackId: string,
    itemId: string,
    newDurationFlicks: number,
    newSourceInFlicks: number,
    policyCode: number,
  ): void {
    invoke(() =>
      this.kernel.ripple_trim(trackId, itemId, newDurationFlicks, newSourceInFlicks, policyCode),
    );
  }

  public rippleSplit(
    trackId: string,
    itemId: string,
    splitAtFlicks: number,
    rightItemId: string,
    policyCode: number,
  ): void {
    invoke(() => this.kernel.ripple_split(trackId, itemId, splitAtFlicks, rightItemId, policyCode));
  }

  public replaceClipWithGap(
    trackId: string,
    clipId: string,
    gapId: string,
    policyCode: number,
  ): void {
    invoke(() => this.kernel.replace_clip_with_gap(trackId, clipId, gapId, policyCode));
  }

  public moveClipFree(
    clipId: string,
    targetTrackId: string,
    startFlicks: number,
    policyCode: number,
  ): void {
    invoke(() => this.kernel.move_clip_free(clipId, targetTrackId, startFlicks, policyCode));
  }

  public trimClipFree(
    clipId: string,
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
    policyCode: number,
  ): void {
    invoke(() =>
      this.kernel.trim_clip_free(clipId, startFlicks, durationFlicks, sourceInFlicks, policyCode),
    );
  }

  public splitClipFree(
    clipId: string,
    splitAtFlicks: number,
    rightClipId: string,
    policyCode: number,
  ): void {
    invoke(() => this.kernel.split_clip_free(clipId, splitAtFlicks, rightClipId, policyCode));
  }

  public removeClipFree(clipId: string, policyCode: number): void {
    invoke(() => this.kernel.remove_clip_free(clipId, policyCode));
  }

  public duplicateClip(
    clipId: string,
    newClipId: string,
    targetTrackId: string,
    startFlicks: number,
  ): void {
    invoke(() => this.kernel.duplicate_clip(clipId, newClipId, targetTrackId, startFlicks));
  }

  public setClipTransform(
    clipId: string,
    transformF64: readonly number[],
    fitModeCode: number,
  ): void {
    invoke(() =>
      this.kernel.set_clip_transform(clipId, Float64Array.from(transformF64), fitModeCode),
    );
  }

  public setClipSpeed(clipId: string, speedMultiplier: number): void {
    invoke(() => this.kernel.set_clip_speed(clipId, speedMultiplier));
  }

  public setClipGain(clipId: string, gainLinear: number, audioMuted: boolean | undefined): void {
    invoke(() => this.kernel.set_clip_gain(clipId, gainLinear, audioMuted ?? undefined));
  }

  public setClipCaptionText(clipId: string, text: string): void {
    invoke(() => this.kernel.set_clip_caption_text(clipId, text));
  }

  public setClipCaptionStyle(clipId: string, fontFamily: string, fontSizePx: number): void {
    invoke(() => this.kernel.set_clip_caption_style(clipId, fontFamily, fontSizePx));
  }

  public setClipAnchor(clipId: string, parentClipId: string | null, sourcePtsFlicks: number): void {
    invoke(() => this.kernel.set_clip_anchor(clipId, parentClipId ?? undefined, sourcePtsFlicks));
  }

  public reconcileAnchors(policyCode: number): void {
    invoke(() => this.kernel.reconcile_anchors(policyCode));
  }

  public extractAudioBatch(spec: ExtractAudioKernelOp): void {
    invoke(() => this.kernel.apply_command_cbor(spec.opsCbor));
  }
}
