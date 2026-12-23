import { z } from "zod";
import { MAX_CBOR_ENVELOPE_BYTES } from "../types";

const NonEmptyId = z.string().min(1).max(256);
const NonNegativeInt53 = z.number().int().nonnegative().safe();
const PositiveInt53 = z.number().int().positive().safe();
const FiniteNum = z.number().finite();

const BoundedBytesSchema = z
  .instanceof(Uint8Array)
  .refine((b) => b.byteLength <= MAX_CBOR_ENVELOPE_BYTES, {
    message: "Payload exceeds 16 MiB cap.",
  });

const TrackKindSchema = z.enum(["main", "overlay", "audio", "caption"]);
const MediaKindSchema = z.enum(["video", "image", "audio", "vector", "caption", "generator"]);
const FitModeSchema = z.enum(["contain", "cover", "native"]);
const OrphanPolicySchema = z.enum(["detach", "cascade_delete"]);
const TransactionActorSchema = z.enum(["human", "agent", "script", "plugin", "system"]);

const SpatialTransformSchema = z.object({
  positionNorm: z.object({ xNorm: FiniteNum, yNorm: FiniteNum }),
  anchorNorm: z.object({ xNorm: FiniteNum, yNorm: FiniteNum }),
  scale: z.object({ x: FiniteNum, y: FiniteNum }),
  rotationRad: FiniteNum,
  fitMode: FitModeSchema,
  opacityNorm: FiniteNum.min(0).max(1),
});

const ContentAnchorSchema = z.object({
  clipId: NonEmptyId,
  sourcePtsFlicks: NonNegativeInt53,
});

export const ClipSpecSchema = z.object({
  clipId: NonEmptyId,
  trackId: NonEmptyId,
  mediaKind: MediaKindSchema,
  assetSha256: z.string().length(64).optional(),
  startFlicks: NonNegativeInt53,
  durationFlicks: PositiveInt53,
  sourceInFlicks: NonNegativeInt53,
  speedMultiplier: FiniteNum.positive(),
  transform: SpatialTransformSchema.optional(),
  anchor: ContentAnchorSchema.optional(),
  gainLinear: FiniteNum.nonnegative().optional(),
  captionText: z.string().max(16_384).optional(),
});

const GapSpecSchema = z.object({
  gapId: NonEmptyId,
  trackId: NonEmptyId,
  startFlicks: NonNegativeInt53,
  durationFlicks: PositiveInt53,
});

export const TimelineOpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("add_track"),
    trackId: NonEmptyId,
    kind: TrackKindSchema,
    name: z.string().max(256),
  }),
  z.object({
    op: z.literal("set_track_state"),
    trackId: NonEmptyId,
    muted: z.boolean().optional(),
    locked: z.boolean().optional(),
  }),
  z.object({ op: z.literal("add_clip"), clip: ClipSpecSchema }),
  z.object({
    op: z.literal("remove_clip"),
    clipId: NonEmptyId,
    orphanPolicy: OrphanPolicySchema.optional(),
  }),
  z.object({
    op: z.literal("move_clip"),
    clipId: NonEmptyId,
    targetTrackId: NonEmptyId,
    startFlicks: NonNegativeInt53,
  }),
  z.object({
    op: z.literal("trim_clip"),
    clipId: NonEmptyId,
    startFlicks: NonNegativeInt53,
    durationFlicks: PositiveInt53,
    sourceInFlicks: NonNegativeInt53,
    orphanPolicy: OrphanPolicySchema.optional(),
  }),
  z.object({
    op: z.literal("split_clip"),
    clipId: NonEmptyId,
    splitAtFlicks: NonNegativeInt53,
    rightClipId: NonEmptyId,
  }),
  z.object({
    op: z.literal("ripple_delete"),
    clipId: NonEmptyId,
    orphanPolicy: OrphanPolicySchema.optional(),
  }),
  z.object({ op: z.literal("insert_gap"), gap: GapSpecSchema }),
  z.object({
    op: z.literal("set_transform"),
    clipId: NonEmptyId,
    transform: SpatialTransformSchema,
  }),
  z.object({
    op: z.literal("set_speed"),
    clipId: NonEmptyId,
    speedMultiplier: FiniteNum.positive(),
  }),
  z.object({
    op: z.literal("set_anchor"),
    clipId: NonEmptyId,
    anchor: ContentAnchorSchema.optional(),
  }),
  z.object({ op: z.literal("set_caption_text"), clipId: NonEmptyId, text: z.string().max(16_384) }),
  z.object({ op: z.literal("set_gain"), clipId: NonEmptyId, gainLinear: FiniteNum.nonnegative() }),
  z.object({ op: z.literal("apply_recipe"), recipe: z.object({ slug: NonEmptyId }).passthrough() }),
  z.object({
    op: z.literal("add_generate_intent"),
    intent: z.object({ intentId: NonEmptyId }).passthrough(),
  }),
]);

const TransactionProvenanceSchema = z.object({
  actor: TransactionActorSchema,
  label: z.string().min(1).max(256),
  modelId: z.string().min(1).max(128).optional(),
  promptHashSha256: z.string().length(64).optional(),
});

const TransactionSchema = z.object({
  schemaVersion: z.literal(1),
  txId: NonEmptyId,
  baseRev: NonNegativeInt53,
  ops: z.array(TimelineOpSchema).max(2_048),
  inverseOps: z.array(TimelineOpSchema).max(2_048).optional(),
  provenance: TransactionProvenanceSchema,
});

/** Strict Zod trust-boundary schema for `append_wal.pendingLocalTx`. */
export const LocalPendingTxSchema = z.object({
  tx: TransactionSchema,
  envelopeCbor: BoundedBytesSchema,
  preTxClipStartFlicks: z.record(NonEmptyId, NonNegativeInt53),
});

/** Strict Zod trust-boundary schema for `sync_push.resolutions` values. */
export const ConflictResolutionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("keep_remote") }),
  z.object({ action: z.literal("keep_local") }),
  z.object({
    action: z.literal("resurrect_local"),
    clipSpec: ClipSpecSchema,
    targetTrackId: NonEmptyId,
  }),
]);
