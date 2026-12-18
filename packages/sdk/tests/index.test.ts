import { describe, expect, it } from "vitest";
import * as sdk from "../src";

function makeValidRecipe(): sdk.EditingRecipe {
  return {
    schemaVersion: sdk.SCHEMA_VERSION,
    slug: "clean-podcast-cut",
    name: "Clean Podcast Cut",
    description: "Balanced voice ducking with 60 ms silence padding.",
    isPublic: true,
    targetAspect: sdk.AspectRatioPreset.Vertical9x16,
    defaultFitMode: sdk.FitMode.Cover,
    captionStyle: {
      fontFamily: "Inter",
      fontSizePx: 48,
      colorHex: "#FFFFFF",
      strokeColorHex: "#000000",
      strokeWidthPx: 2,
      positionYNorm: 0.78,
      maxCharsPerLine: 28,
      animationPreset: "karaoke",
    },
    ducking: {
      enabled: true,
      thresholdDb: -20,
      ratio: 4,
      kneeWidthDb: 6,
      attackMs: 15,
      releaseMs: 250,
      lookaheadMs: 80,
    },
    silence: {
      enabled: true,
      thresholdDb: -38,
      minSilenceDurationMs: 400,
      paddingMs: 60,
    },
  };
}

describe("@muejam/sdk barrel & parity integration", () => {
  it("exports a valid SemVer SDK_VERSION and maintains bidirectional parity with SDK_SYMBOL_CATALOG", () => {
    expect(sdk.SDK_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    const exportedKeys = new Set(Object.keys(sdk));
    const valueEntries = sdk.SDK_SYMBOL_CATALOG.filter((entry) => entry.kind === "value");
    const catalogValueSet = new Set(valueEntries.map((entry) => entry.name));
    expect(valueEntries.length).toBeGreaterThan(30);

    const missingInExports = valueEntries
      .map((entry) => entry.name)
      .filter((name) => !exportedKeys.has(name));
    const missingInCatalog = [...exportedKeys].filter((name) => !catalogValueSet.has(name));
    expect(missingInExports).toEqual([]);
    expect(missingInCatalog).toEqual([]);
  });

  it("supports an offline agent rough-cut workflow through discover -> TransactionBuilder -> DeltaBundle -> validateDeltaBundle -> canonicalizeJson", () => {
    const discovered = sdk.discover("generate intent recipe");
    expect(discovered.entries.length).toBeGreaterThan(0);

    const txId = sdk.transactionId("tx-agent-001");
    const builder = new sdk.TransactionBuilder({
      txId,
      baseRev: sdk.revisionNumber(3),
      provenance: { actor: sdk.TransactionActor.Agent, label: "rough-cut pass" },
    });

    const voTrack = sdk.trackId("audio-vo-1");
    builder.addTrack(voTrack, sdk.TrackKind.Audio, "Voiceover");
    const intentId = builder.generate({
      kind: sdk.GenerateIntentKind.VoiceoverTts,
      targetTrackId: voTrack,
      startFlicks: sdk.nonNegativeFlicks(0),
      durationFlicks: sdk.durationFlicks(sdk.secondsToFlicks(12)),
      prompt: "Welcome to Muejam Studio.",
      estimatedCreditsMax: sdk.estimateDefaultIntentCredits(
        sdk.GenerateIntentKind.VoiceoverTts,
        sdk.durationFlicks(sdk.secondsToFlicks(12)),
      ),
    });
    expect(intentId).toBe(`gen:${txId}:0`);
    builder.applyRecipe(makeValidRecipe());
    const tx = builder.build();

    const bundle = sdk.createDeltaBundle({
      bundleId: sdk.transactionId("bundle-001"),
      baseRev: sdk.revisionNumber(3),
      mode: sdk.ExecuteMode.Propose,
      transactions: [tx],
    });
    expect(bundle.estimatedCreditsTotal).toBe(sdk.DEFAULT_CREDIT_RATES.ttsPerMinute);
    expect(sdk.validateDeltaBundle(bundle)).toEqual({ ok: true });

    const canonical = sdk.canonicalizeJson(bundle);
    const parsed = JSON.parse(canonical) as sdk.DeltaBundle;
    expect(parsed.bundleId).toBe("bundle-001");
    expect(parsed.generateIntents[0]?.intentId).toBe(intentId);
  });

  it("validateDeltaBundle catches secret-bearing intents, invalid recipe padding, duplicate intentIds, and mismatched credit totals", () => {
    const tx1 = new sdk.TransactionBuilder({
      txId: sdk.transactionId("tx-dup"),
      baseRev: sdk.revisionNumber(0),
      provenance: { actor: sdk.TransactionActor.Script, label: "bad" },
    });
    tx1.generate({
      kind: sdk.GenerateIntentKind.BrollVideo,
      targetTrackId: sdk.trackId("main"),
      startFlicks: sdk.nonNegativeFlicks(0),
      durationFlicks: sdk.durationFlicks(sdk.secondsToFlicks(5)),
      prompt: "Use bearer supersecret_token_12345 for footage",
      estimatedCreditsMax: sdk.credits(40),
    });
    const badRecipe = makeValidRecipe();
    tx1.applyRecipe({
      ...badRecipe,
      silence: { ...badRecipe.silence, paddingMs: 10 },
    });
    const built = tx1.build();

    const badBundle: sdk.DeltaBundle = {
      schemaVersion: sdk.SCHEMA_VERSION,
      sdkVersion: sdk.SDK_VERSION,
      bundleId: sdk.transactionId("bundle-bad"),
      baseRev: sdk.revisionNumber(0),
      mode: sdk.ExecuteMode.DryRun,
      transactions: [built, built],
      generateIntents: built.ops.flatMap((op) =>
        op.op === "add_generate_intent" ? [op.intent] : [],
      ),
      estimatedCreditsTotal: sdk.credits(999),
    };

    const result = sdk.validateDeltaBundle(badBundle);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const joined = result.errors.join(" | ");
      expect(joined).toMatch(/bearer|secret/i);
      expect(joined).toMatch(/padding/i);
      expect(joined).toMatch(/duplicate intentId/i);
      expect(joined).toMatch(/estimatedCreditsTotal/i);
    }

    // Forged bundle: tx contains a 40-credit intent, bundle.generateIntents is empty, total = 0.
    const forgedTx = new sdk.TransactionBuilder({
      txId: sdk.transactionId("tx-forged"),
      baseRev: sdk.revisionNumber(0),
      provenance: { actor: sdk.TransactionActor.Agent, label: "forged" },
    });
    forgedTx.generate({
      kind: sdk.GenerateIntentKind.BrollVideo,
      targetTrackId: sdk.trackId("main"),
      startFlicks: sdk.nonNegativeFlicks(0),
      durationFlicks: sdk.durationFlicks(sdk.secondsToFlicks(5)),
      prompt: "Aerial sunset over mountains",
      estimatedCreditsMax: sdk.credits(40),
    });
    const forgedBundle: sdk.DeltaBundle = {
      schemaVersion: sdk.SCHEMA_VERSION,
      sdkVersion: sdk.SDK_VERSION,
      bundleId: sdk.transactionId("bundle-forged"),
      baseRev: sdk.revisionNumber(0),
      mode: sdk.ExecuteMode.Propose,
      transactions: [forgedTx.build()],
      generateIntents: [],
      estimatedCreditsTotal: sdk.credits(0),
    };
    const forgedResult = sdk.validateDeltaBundle(forgedBundle);
    expect(forgedResult.ok).toBe(false);
    if (!forgedResult.ok) {
      expect(forgedResult.errors.join(" | ")).toMatch(/missing transaction op intentId/i);
    }
  });

  it("bounds exponential DAG traversal, deep-freezes nested inputs, and handles null nested objects cleanly", () => {
    // Depth-32 shared-ref DAG would traverse 2^32 nodes without MAX_CANONICAL_JSON_NODES.
    let dag: Record<string, unknown> = { a: 1 };
    for (let i = 0; i < 20; i += 1) {
      dag = { l: dag, r: dag };
    }
    expect(() => sdk.canonicalizeJson(dag)).toThrow(RangeError);

    // Mutating caller recipe/metadata after builder call must not mutate built Transaction.
    const recipe = makeValidRecipe();
    const meta = { tags: ["hook"] };
    const tb = new sdk.TransactionBuilder({
      txId: sdk.transactionId("tx-freeze"),
      baseRev: sdk.revisionNumber(0),
      provenance: { actor: sdk.TransactionActor.Agent, label: "freeze-test" },
    });
    tb.applyRecipe(recipe);
    tb.generate({
      kind: sdk.GenerateIntentKind.ImageAsset,
      targetTrackId: sdk.trackId("overlay-1"),
      startFlicks: sdk.nonNegativeFlicks(0),
      durationFlicks: sdk.durationFlicks(sdk.secondsToFlicks(2)),
      prompt: "Minimal studio background",
      estimatedCreditsMax: sdk.credits(2),
      metadata: meta,
    });
    const built = tb.build();
    (recipe.silence as { paddingMs: number }).paddingMs = 999;
    meta.tags.push("tampered");
    const recipeOp = built.ops[0];
    const intentOp = built.ops[1];
    expect(recipeOp?.op === "apply_recipe" && recipeOp.recipe.silence.paddingMs).toBe(60);
    expect(
      intentOp?.op === "add_generate_intent" &&
        (intentOp.intent.metadata as { tags: string[] }).tags,
    ).toEqual(["hook"]);

    // Null nested objects return { ok: false } instead of throwing TypeError.
    const nullBrand = {
      id: "bk-1",
      ownerId: "u-1",
      name: "Test",
      palette: null,
      fonts: null,
      captionPreset: null,
    } as unknown as sdk.BrandKit;
    expect(sdk.validateBrandKit(nullBrand).ok).toBe(false);
  });
});
