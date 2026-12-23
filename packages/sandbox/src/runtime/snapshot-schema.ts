import type {
  AssetSummary,
  ClipSpec,
  ExecuteMode,
  PlayheadSnapshot,
  ProjectSummary,
  SelectionSnapshot,
  SilenceSpan,
  TrackSummary,
  TranscriptWord,
} from "@muejam/sdk";
import { z } from "zod";
import { MAX_SNAPSHOT_ITEMS } from "./limits";

const ID_MAX = 128;
const TEXT_MAX = 4096;
const TRACK_KIND = z.enum(["main", "overlay", "audio", "caption"]);
const MEDIA_KIND = z.enum(["video", "image", "audio", "vector", "caption", "generator"]);
const FIT_MODE = z.enum(["contain", "cover", "native"]);
const COLOR_SPACE = z.enum(["rec709", "bt2020_pq", "bt2020_hlg"]);
const HASH = z.string().regex(/^[0-9a-f]{64}$/);
const ID = z.string().min(1).max(ID_MAX);
const SAFE_INT = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const POSITIVE_INT = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const FINITE = z.number().finite();

const transformSchema = z.object({
  positionNorm: z.object({ xNorm: FINITE, yNorm: FINITE }),
  anchorNorm: z.object({ xNorm: FINITE, yNorm: FINITE }),
  scale: z.object({ x: FINITE, y: FINITE }),
  rotationRad: FINITE,
  fitMode: FIT_MODE,
  opacityNorm: FINITE,
});

const anchorSchema = z.object({
  clipId: ID,
  sourcePtsFlicks: SAFE_INT,
});

const clipSchema = z.object({
  clipId: ID,
  trackId: ID,
  mediaKind: MEDIA_KIND,
  assetSha256: HASH.optional(),
  startFlicks: SAFE_INT,
  durationFlicks: POSITIVE_INT,
  sourceInFlicks: SAFE_INT,
  speedMultiplier: FINITE.positive(),
  transform: transformSchema.optional(),
  anchor: anchorSchema.optional(),
  gainLinear: FINITE.nonnegative().optional(),
  captionText: z.string().max(TEXT_MAX).optional(),
});

const summarySchema = z.object({
  projectId: ID,
  revision: SAFE_INT,
  widthPx: POSITIVE_INT,
  heightPx: POSITIVE_INT,
  fpsNum: POSITIVE_INT,
  fpsDen: POSITIVE_INT,
  colorSpace: COLOR_SPACE,
  durationFlicks: SAFE_INT,
  trackCount: SAFE_INT,
  clipCount: SAFE_INT,
});

const selectionSchema = z.object({
  selectedClipIds: z.array(ID).max(MAX_SNAPSHOT_ITEMS),
  selectedTrackId: ID.optional(),
  rangeStartFlicks: SAFE_INT.optional(),
  rangeEndFlicks: SAFE_INT.optional(),
});

const playheadSchema = z.object({
  playheadFlicks: SAFE_INT,
  frameIndex: SAFE_INT,
  fpsNum: POSITIVE_INT,
  fpsDen: POSITIVE_INT,
});

const trackSchema = z.object({
  trackId: ID,
  kind: TRACK_KIND,
  name: z.string().min(1).max(TEXT_MAX),
  muted: z.boolean(),
  locked: z.boolean(),
  clipCount: SAFE_INT,
});

const assetSchema = z.object({
  sha256: HASH,
  mediaKind: MEDIA_KIND,
  durationFlicks: SAFE_INT,
  masterWidthPx: POSITIVE_INT,
  masterHeightPx: POSITIVE_INT,
  sampleRateHz: POSITIVE_INT.optional(),
});

const wordSchema = z.object({
  wordId: ID,
  text: z.string().max(TEXT_MAX),
  startFlicks: SAFE_INT,
  endFlicks: SAFE_INT,
  confidenceNorm: FINITE.min(0).max(1),
  speakerId: ID.optional(),
});

const silenceSchema = z.object({
  startFlicks: SAFE_INT,
  endFlicks: SAFE_INT,
  peakDb: FINITE,
});

const entityList = <T extends z.ZodTypeAny>(schema: T) => z.array(schema).max(MAX_SNAPSHOT_ITEMS);
const assetMap = <T extends z.ZodTypeAny>(schema: T) =>
  z
    .record(HASH, z.array(schema).max(MAX_SNAPSHOT_ITEMS))
    .refine((value) => Object.keys(value).length <= MAX_SNAPSHOT_ITEMS, {
      message: "asset semantic map exceeds entry cap",
    });

export const sandboxReadSnapshotSchema = z.object({
  mode: z.enum(["dry_run", "propose"]),
  timeline: z.object({
    summary: summarySchema,
    selection: selectionSchema,
    playhead: playheadSchema,
    tracks: entityList(trackSchema),
    clips: entityList(clipSchema),
    assets: entityList(assetSchema),
  }),
  semantic: z.object({
    words: entityList(wordSchema),
    silences: entityList(silenceSchema),
    wordsByAsset: assetMap(wordSchema),
    silencesByAsset: assetMap(silenceSchema),
  }),
});

export interface SandboxReadSnapshot {
  readonly mode: ExecuteMode;
  readonly timeline: {
    readonly summary: ProjectSummary;
    readonly selection: SelectionSnapshot;
    readonly playhead: PlayheadSnapshot;
    readonly tracks: readonly TrackSummary[];
    readonly clips: readonly ClipSpec[];
    readonly assets: readonly AssetSummary[];
  };
  readonly semantic: {
    readonly words: readonly TranscriptWord[];
    readonly silences: readonly SilenceSpan[];
    readonly wordsByAsset: Readonly<Record<string, readonly TranscriptWord[]>>;
    readonly silencesByAsset: Readonly<Record<string, readonly SilenceSpan[]>>;
  };
}
