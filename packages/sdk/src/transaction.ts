import {
  type AssetSha256,
  type ClipId,
  type Credits,
  credits,
  type DurationFlicks,
  type GenerateIntentId,
  generateIntentId,
  type NonNegativeFlicks,
  type RevisionNumber,
  type TrackId,
  type TransactionId,
} from "./flicks";
import {
  type ClipSpec,
  type ContentAnchor,
  type EditingRecipe,
  type ExecuteMode,
  type GapSpec,
  type GenerateIntent,
  type OrphanAnchorPolicy,
  SCHEMA_VERSION,
  SDK_VERSION,
  type SpatialTransform,
  type TrackKind,
  type TransactionActor,
} from "./timeline";
import {
  freezeClipSpec,
  freezeGenerateIntent,
  freezeProvenance,
  freezeRecipe,
  freezeTransform,
} from "./transaction-freeze";

const MAX_INT53_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/** Discriminated union of all 16 deterministic timeline mutation operations. */
export type TimelineOp =
  | {
      readonly op: "add_track";
      readonly trackId: TrackId;
      readonly kind: TrackKind;
      readonly name: string;
    }
  | {
      readonly op: "set_track_state";
      readonly trackId: TrackId;
      readonly muted?: boolean;
      readonly locked?: boolean;
    }
  | { readonly op: "add_clip"; readonly clip: ClipSpec }
  | {
      readonly op: "remove_clip";
      readonly clipId: ClipId;
      readonly orphanPolicy?: OrphanAnchorPolicy;
    }
  | {
      readonly op: "move_clip";
      readonly clipId: ClipId;
      readonly targetTrackId: TrackId;
      readonly startFlicks: NonNegativeFlicks;
    }
  | {
      readonly op: "trim_clip";
      readonly clipId: ClipId;
      readonly startFlicks: NonNegativeFlicks;
      readonly durationFlicks: DurationFlicks;
      readonly sourceInFlicks: NonNegativeFlicks;
      readonly orphanPolicy?: OrphanAnchorPolicy;
    }
  | {
      readonly op: "split_clip";
      readonly clipId: ClipId;
      readonly splitAtFlicks: NonNegativeFlicks;
      readonly rightClipId: ClipId;
    }
  | {
      readonly op: "ripple_delete";
      readonly clipId: ClipId;
      readonly orphanPolicy?: OrphanAnchorPolicy;
    }
  | { readonly op: "insert_gap"; readonly gap: GapSpec }
  | {
      readonly op: "set_transform";
      readonly clipId: ClipId;
      readonly transform: SpatialTransform;
    }
  | { readonly op: "set_speed"; readonly clipId: ClipId; readonly speedMultiplier: number }
  | { readonly op: "set_anchor"; readonly clipId: ClipId; readonly anchor?: ContentAnchor }
  | { readonly op: "set_caption_text"; readonly clipId: ClipId; readonly text: string }
  | { readonly op: "set_gain"; readonly clipId: ClipId; readonly gainLinear: number }
  | { readonly op: "apply_recipe"; readonly recipe: EditingRecipe }
  | { readonly op: "add_generate_intent"; readonly intent: GenerateIntent };

/** Audit provenance attached to every emitted `Transaction`. */
export interface TransactionProvenance {
  readonly actor: TransactionActor;
  readonly label: string;
  readonly modelId?: string;
  readonly promptHashSha256?: AssetSha256;
}

/** Immutable atomic timeline transaction with optional inverse operations for O(1) undo. */
export interface Transaction {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly txId: TransactionId;
  readonly baseRev: RevisionNumber;
  readonly ops: readonly TimelineOp[];
  readonly inverseOps?: readonly TimelineOp[];
  readonly provenance: TransactionProvenance;
}

/** Pure dry-run or proposed output bundle emitted by Code Mode (`REQ-AGT-02/03`). */
export interface DeltaBundle {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly sdkVersion: typeof SDK_VERSION;
  readonly bundleId: TransactionId;
  readonly baseRev: RevisionNumber;
  readonly mode: ExecuteMode;
  readonly transactions: readonly Transaction[];
  readonly generateIntents: readonly GenerateIntent[];
  readonly estimatedCreditsTotal: Credits;
}

/** Constructor options for `TransactionBuilder`. */
export interface TransactionBuilderOptions {
  readonly txId: TransactionId;
  readonly baseRev: RevisionNumber;
  readonly provenance: TransactionProvenance;
}

/** Inputs for `createDeltaBundle`. */
export interface DeltaBundleInput {
  readonly bundleId: TransactionId;
  readonly baseRev: RevisionNumber;
  readonly mode: ExecuteMode;
  readonly transactions: readonly Transaction[];
}

function assertNonEmptyString(value: string, label: string): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new RangeError(`${label} must be a non-empty string.`);
  }
}

function assertSafeInt(value: number, min: 0 | 1, label: string): void {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${label} must be a safe integer >= ${min}, got ${value}.`);
  }
}

function assertFiniteBound(value: number, min: 0, strict: boolean, label: string): void {
  const invalid = strict ? value <= min : value < min;
  if (!Number.isFinite(value) || invalid) {
    throw new RangeError(
      `${label} must be finite and ${strict ? ">" : ">="} ${min}, got ${value}.`,
    );
  }
}

function withOrphanPolicy<T extends { readonly op: string }>(
  base: T,
  orphanPolicy?: OrphanAnchorPolicy,
): T | (T & { readonly orphanPolicy: OrphanAnchorPolicy }) {
  return orphanPolicy === undefined ? base : { ...base, orphanPolicy };
}

/**
 * Pure, deterministic transaction builder producing frozen `Transaction` envelopes.
 * Emits zero side effects and derives deterministic `GenerateIntentId` handles (`gen:${txId}:${seq}`).
 */
export class TransactionBuilder {
  private readonly txId: TransactionId;
  private readonly baseRev: RevisionNumber;
  private readonly provenance: TransactionProvenance;
  private readonly ops: TimelineOp[] = [];
  private intentSeq = 0;

  constructor(options: TransactionBuilderOptions) {
    assertNonEmptyString(options.txId, "txId");
    assertSafeInt(options.baseRev, 0, "baseRev");
    assertNonEmptyString(options.provenance.label, "provenance.label");
    this.txId = options.txId;
    this.baseRev = options.baseRev;
    this.provenance = freezeProvenance(options.provenance);
  }

  addTrack(trackId: TrackId, kind: TrackKind, name: string): this {
    assertNonEmptyString(trackId, "trackId");
    assertNonEmptyString(name, "name");
    this.ops.push(Object.freeze({ op: "add_track", trackId, kind, name }));
    return this;
  }

  setTrackState(
    trackId: TrackId,
    state: { readonly muted?: boolean; readonly locked?: boolean },
  ): this {
    assertNonEmptyString(trackId, "trackId");
    const op: { op: "set_track_state"; trackId: TrackId; muted?: boolean; locked?: boolean } = {
      op: "set_track_state",
      trackId,
    };
    if (state.muted !== undefined) {
      op.muted = state.muted;
    }
    if (state.locked !== undefined) {
      op.locked = state.locked;
    }
    this.ops.push(Object.freeze(op));
    return this;
  }

  addClip(clip: ClipSpec): this {
    assertNonEmptyString(clip.clipId, "clip.clipId");
    assertNonEmptyString(clip.trackId, "clip.trackId");
    assertSafeInt(clip.startFlicks, 0, "clip.startFlicks");
    assertSafeInt(clip.durationFlicks, 1, "clip.durationFlicks");
    assertSafeInt(clip.sourceInFlicks, 0, "clip.sourceInFlicks");
    assertFiniteBound(clip.speedMultiplier, 0, true, "clip.speedMultiplier");
    if (clip.gainLinear !== undefined) {
      assertFiniteBound(clip.gainLinear, 0, false, "clip.gainLinear");
    }
    this.ops.push(Object.freeze({ op: "add_clip", clip: freezeClipSpec(clip) }));
    return this;
  }

  removeClip(clipId: ClipId, orphanPolicy?: OrphanAnchorPolicy): this {
    assertNonEmptyString(clipId, "clipId");
    this.ops.push(
      Object.freeze(withOrphanPolicy({ op: "remove_clip" as const, clipId }, orphanPolicy)),
    );
    return this;
  }

  moveClip(clipId: ClipId, targetTrackId: TrackId, startFlicks: NonNegativeFlicks): this {
    assertNonEmptyString(clipId, "clipId");
    assertNonEmptyString(targetTrackId, "targetTrackId");
    assertSafeInt(startFlicks, 0, "startFlicks");
    this.ops.push(Object.freeze({ op: "move_clip", clipId, targetTrackId, startFlicks }));
    return this;
  }

  trimClip(
    clipId: ClipId,
    startFlicks: NonNegativeFlicks,
    durationFlicks: DurationFlicks,
    sourceInFlicks: NonNegativeFlicks,
    orphanPolicy?: OrphanAnchorPolicy,
  ): this {
    assertNonEmptyString(clipId, "clipId");
    assertSafeInt(startFlicks, 0, "startFlicks");
    assertSafeInt(durationFlicks, 1, "durationFlicks");
    assertSafeInt(sourceInFlicks, 0, "sourceInFlicks");
    const base = { op: "trim_clip" as const, clipId, startFlicks, durationFlicks, sourceInFlicks };
    this.ops.push(Object.freeze(withOrphanPolicy(base, orphanPolicy)));
    return this;
  }

  splitClip(clipId: ClipId, splitAtFlicks: NonNegativeFlicks, rightClipId: ClipId): this {
    assertNonEmptyString(clipId, "clipId");
    assertSafeInt(splitAtFlicks, 0, "splitAtFlicks");
    assertNonEmptyString(rightClipId, "rightClipId");
    this.ops.push(Object.freeze({ op: "split_clip", clipId, splitAtFlicks, rightClipId }));
    return this;
  }

  rippleDelete(clipId: ClipId, orphanPolicy?: OrphanAnchorPolicy): this {
    assertNonEmptyString(clipId, "clipId");
    this.ops.push(
      Object.freeze(withOrphanPolicy({ op: "ripple_delete" as const, clipId }, orphanPolicy)),
    );
    return this;
  }

  insertGap(gap: GapSpec): this {
    assertNonEmptyString(gap.gapId, "gap.gapId");
    assertNonEmptyString(gap.trackId, "gap.trackId");
    assertSafeInt(gap.startFlicks, 0, "gap.startFlicks");
    assertSafeInt(gap.durationFlicks, 1, "gap.durationFlicks");
    this.ops.push(Object.freeze({ op: "insert_gap", gap: Object.freeze({ ...gap }) }));
    return this;
  }

  setTransform(clipId: ClipId, transform: SpatialTransform): this {
    assertNonEmptyString(clipId, "clipId");
    this.ops.push(
      Object.freeze({ op: "set_transform", clipId, transform: freezeTransform(transform) }),
    );
    return this;
  }

  setSpeed(clipId: ClipId, speedMultiplier: number): this {
    assertNonEmptyString(clipId, "clipId");
    assertFiniteBound(speedMultiplier, 0, true, "speedMultiplier");
    this.ops.push(Object.freeze({ op: "set_speed", clipId, speedMultiplier }));
    return this;
  }

  setAnchor(clipId: ClipId, anchor?: ContentAnchor): this {
    assertNonEmptyString(clipId, "clipId");
    const op =
      anchor === undefined
        ? { op: "set_anchor" as const, clipId }
        : { op: "set_anchor" as const, clipId, anchor: Object.freeze({ ...anchor }) };
    this.ops.push(Object.freeze(op));
    return this;
  }

  setCaptionText(clipId: ClipId, text: string): this {
    assertNonEmptyString(clipId, "clipId");
    if (typeof text !== "string") {
      throw new TypeError("text must be a string.");
    }
    this.ops.push(Object.freeze({ op: "set_caption_text", clipId, text }));
    return this;
  }

  setGain(clipId: ClipId, gainLinear: number): this {
    assertNonEmptyString(clipId, "clipId");
    assertFiniteBound(gainLinear, 0, false, "gainLinear");
    this.ops.push(Object.freeze({ op: "set_gain", clipId, gainLinear }));
    return this;
  }

  applyRecipe(recipe: EditingRecipe): this {
    assertNonEmptyString(recipe.slug, "recipe.slug");
    assertNonEmptyString(recipe.name, "recipe.name");
    this.ops.push(Object.freeze({ op: "apply_recipe", recipe: freezeRecipe(recipe) }));
    return this;
  }

  generate(input: Omit<GenerateIntent, "intentId">): GenerateIntentId {
    assertNonEmptyString(input.targetTrackId, "intent.targetTrackId");
    assertSafeInt(input.startFlicks, 0, "intent.startFlicks");
    assertSafeInt(input.durationFlicks, 1, "intent.durationFlicks");
    assertNonEmptyString(input.prompt, "intent.prompt");
    assertSafeInt(input.estimatedCreditsMax, 0, "intent.estimatedCreditsMax");
    const intentId = generateIntentId(`gen:${this.txId}:${this.intentSeq}`);
    this.intentSeq += 1;
    const intent: GenerateIntent = freezeGenerateIntent({ ...input, intentId });
    this.ops.push(Object.freeze({ op: "add_generate_intent", intent }));
    return intentId;
  }

  build(inverseOps?: readonly TimelineOp[]): Transaction {
    if (this.ops.length === 0) {
      throw new RangeError("Cannot build an empty Transaction.");
    }
    const base: Transaction = {
      schemaVersion: SCHEMA_VERSION,
      txId: this.txId,
      baseRev: this.baseRev,
      ops: Object.freeze(this.ops.slice()),
      provenance: this.provenance,
    };
    if (inverseOps !== undefined) {
      return Object.freeze({ ...base, inverseOps: Object.freeze(inverseOps.slice()) });
    }
    return Object.freeze(base);
  }
}

/** Collect `GenerateIntent` entries across transactions and freeze an immutable `DeltaBundle`. */
export function createDeltaBundle(input: DeltaBundleInput): DeltaBundle {
  assertNonEmptyString(input.bundleId, "bundleId");
  assertSafeInt(input.baseRev, 0, "baseRev");

  const frozenTxs = Object.freeze(input.transactions.slice());
  const intents: GenerateIntent[] = [];
  let totalCreditsBigInt = 0n;

  for (const tx of frozenTxs) {
    for (const op of tx.ops) {
      if (op.op !== "add_generate_intent") {
        continue;
      }
      assertSafeInt(op.intent.estimatedCreditsMax, 0, "intent.estimatedCreditsMax");
      totalCreditsBigInt += BigInt(op.intent.estimatedCreditsMax);
      if (totalCreditsBigInt > MAX_INT53_BIGINT) {
        throw new RangeError("createDeltaBundle estimatedCreditsTotal overflowed JS int53 bounds.");
      }
      intents.push(op.intent);
    }
  }

  return Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    sdkVersion: SDK_VERSION,
    bundleId: input.bundleId,
    baseRev: input.baseRev,
    mode: input.mode,
    transactions: frozenTxs,
    generateIntents: Object.freeze(intents),
    estimatedCreditsTotal: credits(Number(totalCreditsBigInt)),
  });
}
