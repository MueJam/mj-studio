import { describe, expect, it } from "vitest";
import { canonicalizeJson, MAX_CANONICAL_JSON_DEPTH } from "../src/canonical-json";
import {
  clipId,
  credits,
  durationFlicks,
  nonNegativeFlicks,
  revisionNumber,
  trackId,
  transactionId,
} from "../src/flicks";
import type { EditingRecipe } from "../src/timeline";
import {
  AspectRatioPreset,
  createDefaultTransform,
  ExecuteMode,
  FitMode,
  GenerateIntentKind,
  MediaKind,
  OrphanAnchorPolicy,
  SCHEMA_VERSION,
  SDK_VERSION,
  TrackKind,
  TransactionActor,
} from "../src/timeline";
import { createDeltaBundle, TransactionBuilder } from "../src/transaction";

const SAMPLE_RECIPE: EditingRecipe = {
  schemaVersion: SCHEMA_VERSION,
  slug: "clean-podcast",
  name: "Clean Podcast",
  description: "Crisp cuts with ducked music bed.",
  isPublic: true,
  targetAspect: AspectRatioPreset.Landscape16x9,
  defaultFitMode: FitMode.Contain,
  captionStyle: {
    fontFamily: "Inter",
    fontSizePx: 42,
    colorHex: "#FFFFFF",
    strokeColorHex: "#000000",
    strokeWidthPx: 2,
    positionYNorm: 0.85,
    maxCharsPerLine: 28,
    animationPreset: "karaoke",
  },
  ducking: {
    enabled: true,
    thresholdDb: -18,
    ratio: 4,
    kneeWidthDb: 3,
    attackMs: 12,
    releaseMs: 180,
    lookaheadMs: 8,
  },
  silence: {
    enabled: true,
    thresholdDb: -42,
    minSilenceDurationMs: 450,
    paddingMs: 80,
  },
};

function makeBuilder(id = "tx-1") {
  return new TransactionBuilder({
    txId: transactionId(id),
    baseRev: revisionNumber(4),
    provenance: {
      actor: TransactionActor.Agent,
      label: "Apply rough cut",
      modelId: "claude-sonnet",
    },
  });
}

describe("canonicalizeJson", () => {
  it("sorts object keys lexicographically and omits undefined properties", () => {
    const input = { z: 1, a: undefined, b: { y: 2, x: [1, undefined, 3] }, c: "hi" };
    expect(canonicalizeJson(input)).toBe('{"b":{"x":[1,null,3],"y":2},"c":"hi","z":1}');
  });

  it("normalizes -0 to 0", () => {
    expect(canonicalizeJson(-0)).toBe("0");
    expect(canonicalizeJson({ zero: -0, list: [-0] })).toBe('{"list":[0],"zero":0}');
  });

  it("allows shared non-circular sub-objects", () => {
    const shared = { k: 1, a: 2 };
    expect(canonicalizeJson({ first: shared, second: shared })).toBe(
      '{"first":{"a":2,"k":1},"second":{"a":2,"k":1}}',
    );
  });

  it("rejects circular references", () => {
    const node: Record<string, unknown> = { id: 1 };
    node.self = node;
    expect(() => canonicalizeJson(node)).toThrow(RangeError);
  });

  it("enforces MAX_CANONICAL_JSON_DEPTH strictly", () => {
    let atLimit: unknown = { leaf: true };
    for (let index = 0; index < MAX_CANONICAL_JSON_DEPTH; index += 1) {
      atLimit = { nested: atLimit };
    }
    expect(() => canonicalizeJson(atLimit)).not.toThrow();

    const overLimit = { nested: atLimit };
    expect(() => canonicalizeJson(overLimit)).toThrow(RangeError);
  });

  it("rejects BigInt, NaN, Infinity, -Infinity, function, symbol, and root undefined", () => {
    expect(() => canonicalizeJson(10n)).toThrow(TypeError);
    expect(() => canonicalizeJson(Number.NaN)).toThrow(RangeError);
    expect(() => canonicalizeJson(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => canonicalizeJson(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
    expect(() => canonicalizeJson(() => 1)).toThrow(TypeError);
    expect(() => canonicalizeJson(Symbol("s"))).toThrow(TypeError);
    expect(() => canonicalizeJson(undefined)).toThrow(TypeError);
  });
});

describe("TransactionBuilder", () => {
  it("records all 18 TimelineOp kinds including orphanPolicy, tracks and deterministic intent IDs", () => {
    const mainTrack = trackId("trk-main");
    const overlayTrack = trackId("trk-ovl");
    const c1 = clipId("clip-1");
    const c2 = clipId("clip-2");
    const builder = makeBuilder("tx-all");

    const intentId0 = builder.generate({
      kind: GenerateIntentKind.BrollVideo,
      targetTrackId: overlayTrack,
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(705_600_000),
      prompt: "Golden hour city skyline",
      estimatedCreditsMax: credits(40),
    });
    const intentId1 = builder.generate({
      kind: GenerateIntentKind.VoiceoverTts,
      targetTrackId: mainTrack,
      startFlicks: nonNegativeFlicks(100),
      durationFlicks: durationFlicks(705_600_000),
      prompt: "Welcome back to the studio.",
      estimatedCreditsMax: credits(10),
    });

    expect(intentId0).toBe("gen:tx-all:0");
    expect(intentId1).toBe("gen:tx-all:1");

    const tx = builder
      .addTrack(mainTrack, TrackKind.Main, "Main Video")
      .setTrackState(mainTrack, { muted: false, locked: true, hidden: true })
      .addClip({
        clipId: c1,
        trackId: mainTrack,
        mediaKind: MediaKind.Video,
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(1_411_200_000),
        sourceInFlicks: nonNegativeFlicks(0),
        speedMultiplier: 1,
      })
      .removeClip(c1, OrphanAnchorPolicy.CascadeDelete)
      .moveClip(c1, overlayTrack, nonNegativeFlicks(500))
      .trimClip(
        c1,
        nonNegativeFlicks(0),
        durationFlicks(705_600_000),
        nonNegativeFlicks(100),
        OrphanAnchorPolicy.Detach,
      )
      .splitClip(c1, nonNegativeFlicks(352_800_000), c2)
      .rippleDelete(c2, OrphanAnchorPolicy.CascadeDelete)
      .insertGap({
        gapId: clipId("gap-1"),
        trackId: mainTrack,
        startFlicks: nonNegativeFlicks(352_800_000),
        durationFlicks: durationFlicks(705_600),
      })
      .duplicateClip(c1, clipId("dup-1"), overlayTrack, nonNegativeFlicks(705_600_000))
      .removeTrack(overlayTrack)
      .setTransform(c1, createDefaultTransform(FitMode.Cover))
      .setSpeed(c1, 1.5)
      .setAnchor(c1, { clipId: c2, sourcePtsFlicks: nonNegativeFlicks(42) })
      .setCaptionText(c1, "Hello world")
      .setGain(c1, 0.75)
      .applyRecipe(SAMPLE_RECIPE)
      .build();

    expect(tx.schemaVersion).toBe(SCHEMA_VERSION);
    expect("inverseOps" in tx).toBe(false);
    expect(tx.ops).toHaveLength(19);

    const opNames = new Set(tx.ops.map((entry) => entry.op));
    expect(opNames.size).toBe(18);
    expect(tx.ops.find((entry) => entry.op === "set_track_state")).toMatchObject({
      op: "set_track_state",
      trackId: mainTrack,
      muted: false,
      locked: true,
      hidden: true,
    });
    expect(tx.ops.find((entry) => entry.op === "duplicate_clip")).toEqual({
      op: "duplicate_clip",
      clipId: c1,
      newClipId: clipId("dup-1"),
      targetTrackId: overlayTrack,
      startFlicks: nonNegativeFlicks(705_600_000),
    });
    expect(tx.ops.find((entry) => entry.op === "remove_track")).toEqual({
      op: "remove_track",
      trackId: overlayTrack,
    });

    const removeOp = tx.ops.find((entry) => entry.op === "remove_clip");
    expect(removeOp).toEqual({
      op: "remove_clip",
      clipId: c1,
      orphanPolicy: OrphanAnchorPolicy.CascadeDelete,
    });
    const trimOp = tx.ops.find((entry) => entry.op === "trim_clip");
    expect(trimOp?.op === "trim_clip" ? trimOp.orphanPolicy : undefined).toBe(
      OrphanAnchorPolicy.Detach,
    );
    const rippleOp = tx.ops.find((entry) => entry.op === "ripple_delete");
    expect(rippleOp).toEqual({
      op: "ripple_delete",
      clipId: c2,
      orphanPolicy: OrphanAnchorPolicy.CascadeDelete,
    });
  });

  it("freezes emitted transactions and keeps them isolated on builder reuse", () => {
    const builder = makeBuilder("tx-reuse");
    const c1 = clipId("c1");
    builder.setCaptionText(c1, "First");
    const firstTx = builder.build();

    expect(Object.isFrozen(firstTx)).toBe(true);
    expect(Object.isFrozen(firstTx.ops)).toBe(true);
    expect(Object.isFrozen(firstTx.provenance)).toBe(true);

    builder.setCaptionText(c1, "Second");
    const secondTx = builder.build(firstTx.ops);

    expect(firstTx.ops).toHaveLength(1);
    expect(secondTx.ops).toHaveLength(2);
    expect(secondTx.inverseOps).toHaveLength(1);
    expect(Object.isFrozen(secondTx.inverseOps)).toBe(true);
  });

  it("rejects empty transactions, speed <= 0, gain < 0, and non-finite inputs", () => {
    const builder = makeBuilder("tx-err");
    expect(() => builder.build()).toThrow(RangeError);
    expect(() => builder.setSpeed(clipId("c1"), 0)).toThrow(RangeError);
    expect(() => builder.setSpeed(clipId("c1"), -2)).toThrow(RangeError);
    expect(() => builder.setSpeed(clipId("c1"), Number.NaN)).toThrow(RangeError);
    expect(() => builder.setGain(clipId("c1"), -0.01)).toThrow(RangeError);
    expect(() => builder.setGain(clipId("c1"), Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => builder.setGain(clipId("c1"), 0)).not.toThrow();
  });

  it("does not advance intent sequence when generate validation fails", () => {
    const builder = makeBuilder("tx-seq");
    expect(() =>
      builder.generate({
        kind: GenerateIntentKind.ImageAsset,
        targetTrackId: trackId("trk-1"),
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(1),
        prompt: "   ",
        estimatedCreditsMax: credits(2),
      }),
    ).toThrow(RangeError);

    const id = builder.generate({
      kind: GenerateIntentKind.ImageAsset,
      targetTrackId: trackId("trk-1"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(1),
      prompt: "Studio desk macro shot",
      estimatedCreditsMax: credits(2),
    });
    expect(id).toBe("gen:tx-seq:0");
  });
});

describe("createDeltaBundle", () => {
  it("sums credits across transactions, freezes arrays, and round-trips canonical JSON", () => {
    const txA = makeBuilder("tx-a");
    txA.generate({
      kind: GenerateIntentKind.BrollVideo,
      targetTrackId: trackId("trk-v"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(705_600_000),
      prompt: "Ocean waves aerial",
      estimatedCreditsMax: credits(40),
    });

    const txB = makeBuilder("tx-b");
    txB.generate({
      kind: GenerateIntentKind.CaptionTranslate,
      targetTrackId: trackId("trk-c"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(705_600_000),
      prompt: "Translate captions to Arabic",
      estimatedCreditsMax: credits(2),
    });

    const bundle = createDeltaBundle({
      bundleId: transactionId("bundle-1"),
      baseRev: revisionNumber(4),
      mode: ExecuteMode.DryRun,
      transactions: [txA.build(), txB.build()],
    });

    expect(bundle.sdkVersion).toBe(SDK_VERSION);
    expect(bundle.generateIntents).toHaveLength(2);
    expect(bundle.estimatedCreditsTotal).toBe(42);
    expect(Object.isFrozen(bundle)).toBe(true);
    expect(Object.isFrozen(bundle.transactions)).toBe(true);
    expect(Object.isFrozen(bundle.generateIntents)).toBe(true);

    const encoded = canonicalizeJson(bundle);
    const decoded = JSON.parse(encoded) as typeof bundle;
    expect(canonicalizeJson(decoded)).toBe(encoded);
  });

  it("rejects int53 credit overflow", () => {
    const txA = makeBuilder("tx-ovf-a");
    txA.generate({
      kind: GenerateIntentKind.BrollVideo,
      targetTrackId: trackId("trk-v"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(1),
      prompt: "Huge batch A",
      estimatedCreditsMax: credits(Number.MAX_SAFE_INTEGER),
    });
    const txB = makeBuilder("tx-ovf-b");
    txB.generate({
      kind: GenerateIntentKind.BrollVideo,
      targetTrackId: trackId("trk-v"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(1),
      prompt: "Huge batch B",
      estimatedCreditsMax: credits(1),
    });

    expect(() =>
      createDeltaBundle({
        bundleId: transactionId("bundle-ovf"),
        baseRev: revisionNumber(0),
        mode: ExecuteMode.Propose,
        transactions: [txA.build(), txB.build()],
      }),
    ).toThrow(RangeError);
  });
});
