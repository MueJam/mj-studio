export interface WasmKernelHandle {
  free(): void;
  loadSnapshot?: never;
  canonical_snapshot_cbor(): Uint8Array;
  doc_hash_hex(): string;
  snapshot_rev(): number;
  undo(): boolean;
  redo(): boolean;
  can_undo(): boolean;
  can_redo(): boolean;
  add_track(trackId: string, kindCode: number, name: string): Uint8Array;
  remove_track(trackId: string): Uint8Array;
  set_track_state(
    trackId: string,
    muted?: boolean | null,
    locked?: boolean | null,
    hidden?: boolean | null,
  ): Uint8Array;
  insert_video_clip(
    trackId: string,
    clipId: string,
    assetSha256: string,
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
    speed: number,
    masterWidthPx: number,
    masterHeightPx: number,
    colorSpaceCode: number,
  ): Uint8Array;
  insert_audio_clip(
    trackId: string,
    clipId: string,
    assetSha256: string,
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
    speed: number,
    sampleRateHz: number,
    gainLinear: number,
    roleCode: number,
  ): Uint8Array;
  insert_caption_clip(
    trackId: string,
    clipId: string,
    text: string,
    fontFamily: string,
    fontSizePx: number,
    startFlicks: number,
    durationFlicks: number,
    anchorParentId?: string | null,
    anchorSourcePtsFlicks?: number,
  ): Uint8Array;
  insert_gap(
    trackId: string,
    gapId: string,
    startFlicks: number,
    durationFlicks: number,
  ): Uint8Array;
  apply_command_cbor(opsCbor: Uint8Array): Uint8Array;
  ripple_delete(trackId: string, itemId: string, policyCode: number): Uint8Array;
  ripple_move(trackId: string, itemId: string, targetIndex: number, policyCode: number): Uint8Array;
  ripple_trim(
    trackId: string,
    itemId: string,
    newDurationFlicks: number,
    newSourceInFlicks: number,
    policyCode: number,
  ): Uint8Array;
  ripple_split(
    trackId: string,
    itemId: string,
    splitAtFlicks: number,
    rightItemId: string,
    policyCode: number,
  ): Uint8Array;
  replace_clip_with_gap(
    trackId: string,
    clipId: string,
    gapId: string,
    policyCode: number,
  ): Uint8Array;
  move_clip_free(
    clipId: string,
    targetTrackId: string,
    startFlicks: number,
    policyCode: number,
  ): Uint8Array;
  trim_clip_free(
    clipId: string,
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
    policyCode: number,
  ): Uint8Array;
  split_clip_free(
    clipId: string,
    splitAtFlicks: number,
    rightClipId: string,
    policyCode: number,
  ): Uint8Array;
  remove_clip_free(clipId: string, policyCode: number): Uint8Array;
  duplicate_clip(
    clipId: string,
    newClipId: string,
    targetTrackId: string,
    startFlicks: number,
  ): Uint8Array;
  set_clip_transform(
    clipId: string,
    transformF64: Float64Array | number[],
    fitModeCode: number,
  ): Uint8Array;
  set_clip_speed(clipId: string, speedMultiplier: number): Uint8Array;
  set_clip_gain(clipId: string, gainLinear: number, audioMuted?: boolean | null): Uint8Array;
  set_clip_caption_text(clipId: string, text: string): Uint8Array;
  set_clip_caption_style(clipId: string, fontFamily: string, fontSizePx: number): Uint8Array;
  set_clip_anchor(
    clipId: string,
    parentClipId?: string | null,
    sourcePtsFlicks?: number,
  ): Uint8Array;
  reconcile_anchors(policyCode: number): Uint8Array;
}

export interface WasmKernelConstructor {
  new (
    widthPx: number,
    heightPx: number,
    fpsNum: number,
    fpsDen: number,
    colorSpaceCode: number,
    audioSampleRateHz: number,
  ): WasmKernelHandle;
  from_snapshot_cbor(bytes: Uint8Array): WasmKernelHandle;
}

export interface WasmGlueModule {
  readonly WasmTimelineKernel: WasmKernelConstructor;
  readonly default: () => Promise<unknown>;
}
