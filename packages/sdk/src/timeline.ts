import type {
  AssetSha256,
  ClipId,
  Credits,
  DurationFlicks,
  Flicks,
  GenerateIntentId,
  NonNegativeFlicks,
  RevisionNumber,
  TrackId,
} from "./flicks";

/** Semantic version of `@muejam/sdk`. */
export const SDK_VERSION = "0.1.0" as const;

/** Wire schema version for `Transaction`, `DeltaBundle`, and `EditingRecipe` envelopes. */
export const SCHEMA_VERSION = 1 as const;

/** Code Mode execution mode (`REQ-AGT-02`). */
export const ExecuteMode = {
  DryRun: "dry_run",
  Propose: "propose",
} as const;
export type ExecuteMode = (typeof ExecuteMode)[keyof typeof ExecuteMode];

/** Provenance actor recorded on every committed `Transaction`. */
export const TransactionActor = {
  Human: "human",
  Agent: "agent",
  Script: "script",
  Plugin: "plugin",
  System: "system",
} as const;
export type TransactionActor = (typeof TransactionActor)[keyof typeof TransactionActor];

/** Timeline track roles (`SRS §3.2`). */
export const TrackKind = {
  Main: "main",
  Overlay: "overlay",
  Audio: "audio",
  Caption: "caption",
} as const;
export type TrackKind = (typeof TrackKind)[keyof typeof TrackKind];

/** Discriminated media kinds (`SRS §3.2`). */
export const MediaKind = {
  Video: "video",
  Image: "image",
  Audio: "audio",
  Vector: "vector",
  Caption: "caption",
  Generator: "generator",
} as const;
export type MediaKind = (typeof MediaKind)[keyof typeof MediaKind];

/** Proxy-invariant fit policy (`Eq. 2`). */
export const FitMode = {
  Contain: "contain",
  Cover: "cover",
  Native: "native",
} as const;
export type FitMode = (typeof FitMode)[keyof typeof FitMode];

/** Orphan-anchor behavior when parent clip is deleted or trimmed past `sourcePtsFlicks` (`Eq. 3`). */
export const OrphanAnchorPolicy = {
  Detach: "detach",
  CascadeDelete: "cascade_delete",
} as const;
export type OrphanAnchorPolicy = (typeof OrphanAnchorPolicy)[keyof typeof OrphanAnchorPolicy];

/** Working color space identifier (`REQ-DATA-03`). */
export const ColorSpaceId = {
  Rec709: "rec709",
  Bt2020Pq: "bt2020_pq",
  Bt2020Hlg: "bt2020_hlg",
} as const;
export type ColorSpaceId = (typeof ColorSpaceId)[keyof typeof ColorSpaceId];

/** Canonical output aspect-ratio presets. */
export const AspectRatioPreset = {
  Landscape16x9: "16:9",
  Vertical9x16: "9:16",
  Square1x1: "1:1",
  Portrait4x5: "4:5",
} as const;
export type AspectRatioPreset = (typeof AspectRatioPreset)[keyof typeof AspectRatioPreset];

/** Declarative `GenerateIntent` kinds (`REQ-AGT-03`, zero side effects in `execute()`). */
export const GenerateIntentKind = {
  BrollVideo: "broll_video",
  VoiceoverTts: "voiceover_tts",
  ImageAsset: "image_asset",
  MusicBed: "music_bed",
  SfxClip: "sfx_clip",
  CaptionTranslate: "caption_translate",
} as const;
export type GenerateIntentKind = (typeof GenerateIntentKind)[keyof typeof GenerateIntentKind];

/** Allowed raster logo MIME types for `BrandKit` (inline SVG forbidden per `REQ-DATA-03`). */
export type AllowedBrandLogoMime = "image/png" | "image/webp";

/** Normalized screen-space transform (`Eq. 2`: `+x` right, `+y` down, CW `+rotationRad`). */
export interface SpatialTransform {
  readonly positionNorm: { readonly xNorm: number; readonly yNorm: number };
  readonly anchorNorm: { readonly xNorm: number; readonly yNorm: number };
  readonly scale: { readonly x: number; readonly y: number };
  readonly rotationRad: number;
  readonly fitMode: FitMode;
  readonly opacityNorm: number;
}

/** Content-locked overlay/caption anchor referencing parent source media PTS (`Eq. 3`). */
export interface ContentAnchor {
  readonly clipId: ClipId;
  readonly sourcePtsFlicks: NonNegativeFlicks;
}

/** Timeline clip descriptor exposed by read lenses and `add_clip` ops. */
export interface ClipSpec {
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  readonly mediaKind: MediaKind;
  readonly assetSha256?: AssetSha256;
  readonly startFlicks: NonNegativeFlicks;
  readonly durationFlicks: DurationFlicks;
  readonly sourceInFlicks: NonNegativeFlicks;
  readonly speedMultiplier: number;
  readonly transform?: SpatialTransform;
  readonly anchor?: ContentAnchor;
  readonly gainLinear?: number;
  readonly captionText?: string;
}

/** Explicit silence gap occupying a slot on magnetic `main` tracks (`SRS §3.2`). */
export interface GapSpec {
  readonly gapId: ClipId;
  readonly trackId: TrackId;
  readonly startFlicks: NonNegativeFlicks;
  readonly durationFlicks: DurationFlicks;
}

/** Tenant-scoped media asset metadata returned by `ISdkTimelineReadView.getAssets()`. */
export interface AssetSummary {
  readonly sha256: AssetSha256;
  readonly mediaKind: MediaKind;
  readonly durationFlicks: DurationFlicks;
  readonly masterWidthPx: number;
  readonly masterHeightPx: number;
  readonly sampleRateHz?: number;
}

/** Track metadata returned by `ISdkTimelineReadView.getTracks()`. */
export interface TrackSummary {
  readonly trackId: TrackId;
  readonly kind: TrackKind;
  readonly name: string;
  readonly muted: boolean;
  readonly locked: boolean;
  readonly hidden?: boolean;
  readonly clipCount: number;
}

/** Fast-path `getSummary()` return shape (`REQ-AGT-01`). */
export interface ProjectSummary {
  readonly projectId: string;
  readonly revision: RevisionNumber;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly colorSpace: ColorSpaceId;
  readonly durationFlicks: NonNegativeFlicks;
  readonly trackCount: number;
  readonly clipCount: number;
}

/** Fast-path `getSelection()` return shape (`REQ-AGT-01`). */
export interface SelectionSnapshot {
  readonly selectedClipIds: readonly ClipId[];
  readonly selectedTrackId?: TrackId;
  readonly rangeStartFlicks?: NonNegativeFlicks;
  readonly rangeEndFlicks?: NonNegativeFlicks;
}

/** Fast-path `getPlayheadFrame()` return shape (`REQ-AGT-01`). */
export interface PlayheadSnapshot {
  readonly playheadFlicks: NonNegativeFlicks;
  readonly frameIndex: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
}

/** Word-level ASR timestamp interval `[startFlicks, endFlicks)` (`REQ-SEM-01/02`). */
export interface TranscriptWord {
  readonly wordId: string;
  readonly text: string;
  readonly startFlicks: NonNegativeFlicks;
  readonly endFlicks: NonNegativeFlicks;
  readonly confidenceNorm: number;
  readonly speakerId?: string;
}

/** Detected silence interval `[startFlicks, endFlicks)` for rough-cut excision (`REQ-SEM-02`). */
export interface SilenceSpan {
  readonly startFlicks: NonNegativeFlicks;
  readonly endFlicks: NonNegativeFlicks;
  readonly peakDb: number;
}

/** Read-only timeline lens bound into `T-021`/`T-022` Code Mode sandboxes. */
export interface ISdkTimelineReadView {
  getSummary(): ProjectSummary;
  getSelection(): SelectionSnapshot;
  getPlayheadFrame(): PlayheadSnapshot;
  getTracks(): readonly TrackSummary[];
  getClips(trackIdFilter?: TrackId): readonly ClipSpec[];
  getAssets(): readonly AssetSummary[];
}

/** Read-only ASR/semantic lens bound into `T-021`/`T-022` Code Mode sandboxes. */
export interface ISdkSemanticReadView {
  getTranscriptWords(assetFilter?: AssetSha256): readonly TranscriptWord[];
  getSilences(assetFilter?: AssetSha256): readonly SilenceSpan[];
}

/** Host bridge contract connecting `T-021` QuickJS Sandbox and `T-022` firewall. */
export interface ICodeModeHost {
  readonly timeline: ISdkTimelineReadView;
  readonly semantic: ISdkSemanticReadView;
  readonly mode: ExecuteMode;
}

/** Pure declarative placeholder intent emitted by `tx.generate()` (`REQ-AGT-03`). */
export interface GenerateIntent {
  readonly intentId: GenerateIntentId;
  readonly kind: GenerateIntentKind;
  readonly targetTrackId: TrackId;
  readonly startFlicks: NonNegativeFlicks;
  readonly durationFlicks: DurationFlicks;
  readonly prompt: string;
  readonly estimatedCreditsMax: Credits;
  readonly anchor?: ContentAnchor;
  readonly providerHint?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/** Declarative caption styling shared between `EditingRecipe` and `BrandKit`. */
export interface RecipeCaptionStyle {
  readonly fontFamily: string;
  readonly fontSizePx: number;
  readonly colorHex: string;
  readonly strokeColorHex: string;
  readonly strokeWidthPx: number;
  readonly backgroundHex?: string;
  readonly positionYNorm: number;
  readonly maxCharsPerLine: number;
  readonly highlightColorHex?: string;
  readonly animationPreset: "none" | "pop" | "karaoke" | "fade";
}

/** Declarative Eq. (4) ducking parameters embedded in an `EditingRecipe`. */
export interface RecipeDuckingPreset {
  readonly enabled: boolean;
  readonly thresholdDb: number;
  readonly ratio: number;
  readonly kneeWidthDb: number;
  readonly attackMs: number;
  readonly releaseMs: number;
  readonly lookaheadMs: number;
}

/** Declarative silence excision parameters (`paddingMs` in `[30, 150]` per `REQ-SEM-02`). */
export interface RecipeSilencePreset {
  readonly enabled: boolean;
  readonly thresholdDb: number;
  readonly minSilenceDurationMs: number;
  readonly paddingMs: number;
}

/** Public shareable JSON Editing Recipe (`muejam.com/r/<slug>`, `REQ-EXT-01`). */
export interface EditingRecipe {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly isPublic: boolean;
  readonly targetAspect: AspectRatioPreset;
  readonly defaultFitMode: FitMode;
  readonly captionStyle: RecipeCaptionStyle;
  readonly ducking: RecipeDuckingPreset;
  readonly silence: RecipeSilencePreset;
}

/** Validated raster logo reference for a `BrandKit` (strictly PNG or WebP). */
export interface BrandKitLogoAsset {
  readonly logoR2Key: string;
  readonly logoMimeType: AllowedBrandLogoMime;
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Creator Brand Kit (`REQ-DATA-03`, `P0` tier differentiator). */
export interface BrandKit {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly palette: {
    readonly primaryHex: string;
    readonly secondaryHex: string;
    readonly accentHex: string;
    readonly backgroundHex: string;
    readonly textHex: string;
  };
  readonly fonts: {
    readonly headingFamily: string;
    readonly bodyFamily: string;
    readonly captionFamily: string;
  };
  readonly logoAsset?: BrandKitLogoAsset;
  readonly captionPreset: RecipeCaptionStyle;
}

/** Helper creating a centered proxy-invariant `SpatialTransform` (`Eq. 2`). */
export function createDefaultTransform(fitMode: FitMode = FitMode.Contain): SpatialTransform {
  return {
    positionNorm: { xNorm: 0.5, yNorm: 0.5 },
    anchorNorm: { xNorm: 0.5, yNorm: 0.5 },
    scale: { x: 1, y: 1 },
    rotationRad: 0,
    fitMode,
    opacityNorm: 1,
  };
}

/** Helper validating signed Flicks delta ordering for `[startFlicks, endFlicks)` spans. */
export function spanDurationFlicks(start: NonNegativeFlicks, end: NonNegativeFlicks): Flicks {
  return (end - start) as Flicks;
}
