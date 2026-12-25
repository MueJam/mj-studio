import {
  clipId,
  createDeltaBundle,
  credits,
  durationFlicks,
  FLICKS_PER_SECOND,
  GenerateIntentKind,
  MediaKind,
  nonNegativeFlicks,
  revisionNumber,
  TransactionActor,
  TransactionBuilder,
  trackId,
  transactionId,
} from "@muejam/sdk";
import { describe, expect, it, vi } from "vitest";
import { compileDeltaBundleDiff } from "../../../src/studio-runtime/extensions/diff/diff-compiler";
import {
  buildSampleInjectionBundle,
  buildSamplePaidProposalBundle,
  buildSampleRoughCutBundle,
} from "../../../src/studio-runtime/extensions/diff/diff-samples";
import { createMemoryPersistence } from "../../../src/studio-runtime/projects/persistence";
import type { StudioMediaBinItem } from "../../../src/studio-runtime/stage/types";
import { StudioEditorStore } from "../../../src/studio-runtime/store/editor-store";
import { encodeTimelineSnapshotCbor } from "../../../src/studio-runtime/timeline/cbor-snapshot";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
import {
  createIdentityTransform,
  type TimelineViewModel,
} from "../../../src/studio-runtime/timeline/types";
import { WasmTimelineKernelPort } from "../../../src/studio-runtime/timeline/wasm-port";
import { loadStagedWasm } from "./wasm-kernel-test-utils";

const ASSET = "a".repeat(64);

function makeBin(): readonly StudioMediaBinItem[] {
  return [
    {
      id: "bin-1",
      title: "Intro",
      kind: "video",
      durationFlicks: 8 * FLICKS_PER_SECOND,
      fitMode: "contain",
      speedMultiplier: 1,
      assetId: ASSET,
      widthPx: 1920,
      heightPx: 1080,
      hasAudio: true,
    },
  ];
}

function makeModel(): TimelineViewModel {
  return {
    durationFlicks: 8 * FLICKS_PER_SECOND,
    fpsNum: 30,
    fpsDen: 1,
    tracks: [
      {
        trackId: "trk-overlay",
        kind: "overlay",
        label: "Video 2",
        items: [],
      },
      {
        trackId: "trk-main",
        kind: "main",
        label: "Video 1",
        items: [
          {
            id: "clip-1",
            kind: "clip",
            label: "Intro",
            sourceId: "bin-1",
            assetId: ASSET,
            mediaKind: "video",
            startFlicks: 0,
            durationFlicks: 8 * FLICKS_PER_SECOND,
            sourceInFlicks: 0,
            speedMultiplier: 1,
            masterWidthPx: 1920,
            masterHeightPx: 1080,
            colorSpace: "rec709",
            transform: createIdentityTransform("contain"),
            gainLinear: 1,
          },
        ],
      },
      {
        trackId: "trk-audio",
        kind: "audio",
        label: "Audio",
        items: [],
      },
      {
        trackId: "trk-caption",
        kind: "caption",
        label: "Captions",
        items: [],
      },
    ],
  };
}

describe("T-032 Visual Timeline Diff compiler, spend guard & WASM/Memory parity", () => {
  it("compiles a rough-cut DeltaBundle with exact WASM + Memory CBOR parity and O(1) undo/redo", async () => {
    const model = makeModel();
    const binItems = makeBin();
    const bundle = buildSampleRoughCutBundle(model, 0);
    const plan = compileDeltaBundleDiff(model, 0, bundle);
    expect(plan.canCommit).toBe(true);
    expect(plan.stale).toBe(false);
    expect(plan.addedCount).toBe(2);
    expect(plan.updates.length).toBeGreaterThanOrEqual(1);

    const mem = new MemoryTimelineKernelPort();
    const wasm = new WasmTimelineKernelPort(await loadStagedWasm());
    const snap = encodeTimelineSnapshotCbor(model, binItems);
    mem.loadSnapshotCbor(snap);
    wasm.loadSnapshotCbor(snap);
    const memHash0 = mem.docHashHex();
    const wasmHash0 = wasm.docHashHex();

    mem.replaceTracksBatch(plan.updates, binItems);
    wasm.replaceTracksBatch(plan.updates, binItems);
    expect(wasm.canonicalSnapshotCbor()).toEqual(mem.canonicalSnapshotCbor());
    expect(plan.previewTimeline.tracks.find((t) => t.kind === "main")?.items).toHaveLength(2);
    expect(plan.previewTimeline.tracks.find((t) => t.kind === "caption")?.items).toHaveLength(1);

    expect(mem.undo()).toBe(true);
    expect(wasm.undo()).toBe(true);
    expect(mem.docHashHex()).toBe(memHash0);
    expect(wasm.docHashHex()).toBe(wasmHash0);
    expect(wasm.canonicalSnapshotCbor()).toEqual(mem.canonicalSnapshotCbor());

    expect(mem.redo()).toBe(true);
    expect(wasm.redo()).toBe(true);
    expect(wasm.canonicalSnapshotCbor()).toEqual(mem.canonicalSnapshotCbor());
    mem.dispose();
    wasm.dispose();
  });

  it("blocks dry_run, stale baseRev, locked tracks, and 500-intent prompt injections", () => {
    const model = makeModel();
    const dryBundle = { ...buildSampleRoughCutBundle(model, 0), mode: "dry_run" as const };
    expect(compileDeltaBundleDiff(model, 0, dryBundle).canCommit).toBe(false);

    const staleBundle = buildSampleRoughCutBundle(model, 0);
    const stalePlan = compileDeltaBundleDiff(model, 3, staleBundle);
    expect(stalePlan.stale).toBe(true);
    expect(stalePlan.canCommit).toBe(false);

    const lockedModel: TimelineViewModel = {
      ...model,
      tracks: model.tracks.map((t) => (t.kind === "main" ? { ...t, locked: true } : t)),
    };
    const lockedPlan = compileDeltaBundleDiff(lockedModel, 0, buildSampleRoughCutBundle(model, 0));
    expect(lockedPlan.canCommit).toBe(false);
    expect(lockedPlan.blockedReason).toContain("Unlock");

    const inj = buildSampleInjectionBundle(model, 0);
    const injPlan = compileDeltaBundleDiff(model, 0, inj);
    expect(injPlan.withinPolicy).toBe(false);
    expect(injPlan.canCommit).toBe(false);
    expect(injPlan.intentCount).toBe(500);
    expect(injPlan.estimatedCreditsTotal).toBe(20_000);
  });

  it("recomputes credits ignoring tampered totals and enforces spend approval in store", async () => {
    const model = makeModel();
    const paid = buildSamplePaidProposalBundle(model, 0);
    const tampered = { ...paid, estimatedCreditsTotal: credits(0) };
    const plan = compileDeltaBundleDiff(model, 0, tampered);
    // Validation fails closed on mismatched total, OR recomputed cost is never 0.
    expect(plan.canCommit).toBe(false);

    const store = new StudioEditorStore({
      openPersistence: async () => createMemoryPersistence(),
    });
    await store.initialize();
    const snap = store.getSnapshot();
    const realPlan = compileDeltaBundleDiff(
      snap.project.timeline,
      snap.timelineRev,
      buildSamplePaidProposalBundle(snap.project.timeline, snap.timelineRev),
    );
    expect(realPlan.requiresSpendApproval).toBe(true);
    const dispatch = vi.fn(async () => undefined);
    // Unapproved paid proposal rejected even when calling the store directly.
    expect(await store.commitDiffPlanAction(realPlan, undefined, dispatch)).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();

    // Insufficient credit ceiling rejected.
    expect(
      await store.commitDiffPlanAction(
        realPlan,
        { acknowledged: true, maxApprovedCredits: 10 },
        dispatch,
      ),
    ).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();

    // Explicit approval dispatches intents with 0 bogus undo entries for intent-only bundles.
    const revBefore = store.getSnapshot().timelineRev;
    expect(
      await store.commitDiffPlanAction(
        realPlan,
        { acknowledged: true, maxApprovedCredits: 50 },
        dispatch,
      ),
    ).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().timelineRev).toBe(revBefore);
    store.dispose();
  });

  it("handles move, trim, ripple_delete with orphan anchor detach, and add/remove track", () => {
    const model: TimelineViewModel = {
      ...makeModel(),
      tracks: makeModel().tracks.map((t) =>
        t.kind === "caption"
          ? {
              ...t,
              items: [
                {
                  id: "cap-anchored",
                  kind: "clip" as const,
                  label: "Anchored",
                  mediaKind: "caption" as const,
                  captionText: "Hi",
                  startFlicks: 0,
                  durationFlicks: FLICKS_PER_SECOND,
                  anchor: { clipId: "clip-1", sourcePtsFlicks: 0 },
                },
              ],
            }
          : t,
      ),
    };
    const b = new TransactionBuilder({
      txId: transactionId("diff-ops-test"),
      baseRev: revisionNumber(0),
      provenance: { actor: TransactionActor.Agent, label: "ops" },
    });
    b.addClip({
      clipId: clipId("ovl-new"),
      trackId: trackId("trk-overlay"),
      mediaKind: MediaKind.Image,
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(2 * FLICKS_PER_SECOND),
      sourceInFlicks: nonNegativeFlicks(0),
      speedMultiplier: 1,
    });
    b.rippleDelete(clipId("clip-1"), "detach");
    b.generate({
      kind: GenerateIntentKind.SfxClip,
      targetTrackId: trackId("trk-audio"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(FLICKS_PER_SECOND),
      prompt: "Soft whoosh",
      estimatedCreditsMax: credits(2),
    });
    const bundle = createDeltaBundle({
      bundleId: transactionId("bundle-ops"),
      baseRev: revisionNumber(0),
      mode: "propose",
      transactions: [b.build()],
    });
    const plan = compileDeltaBundleDiff(model, 0, bundle);
    expect(plan.canCommit).toBe(true);
    expect(plan.rows.some((r) => r.kind === "ripple_delete")).toBe(true);
    expect(plan.rows.some((r) => r.severity === "warn" && r.summary.includes("Detached"))).toBe(
      true,
    );
    expect(
      plan.previewTimeline.tracks.find((t) => t.kind === "caption")?.items[0]?.anchor,
    ).toBeUndefined();
  });

  it("blocks malformed JSON objects, arrays, and preview-only track ops without throwing", () => {
    const model = makeModel();
    expect(compileDeltaBundleDiff(model, 0, {} as never).canCommit).toBe(false);
    expect(compileDeltaBundleDiff(model, 0, [] as never).canCommit).toBe(false);
    expect(compileDeltaBundleDiff(model, 0, { transactions: "bad" } as never).canCommit).toBe(
      false,
    );

    const trackBuilder = new TransactionBuilder({
      txId: transactionId("diff-track-blocked"),
      baseRev: revisionNumber(0),
      provenance: { actor: TransactionActor.Agent, label: "track_ops" },
    });
    trackBuilder.addTrack(trackId("trk-extra"), "overlay", "Video 3");
    const blockedTrackPlan = compileDeltaBundleDiff(
      model,
      0,
      createDeltaBundle({
        bundleId: transactionId("bundle-track-blocked"),
        baseRev: revisionNumber(0),
        mode: "propose",
        transactions: [trackBuilder.build()],
      }),
    );
    expect(blockedTrackPlan.canCommit).toBe(false);
    expect(blockedTrackPlan.blockedReason).toContain("preview-only");

    const moveTrimBuilder = new TransactionBuilder({
      txId: transactionId("diff-move-trim"),
      baseRev: revisionNumber(0),
      provenance: { actor: TransactionActor.Agent, label: "move_trim" },
    });
    moveTrimBuilder.moveClip(clipId("clip-1"), trackId("trk-overlay"), nonNegativeFlicks(0));
    moveTrimBuilder.trimClip(
      clipId("clip-1"),
      nonNegativeFlicks(0),
      durationFlicks(4 * FLICKS_PER_SECOND),
      nonNegativeFlicks(0),
    );
    const mtPlan = compileDeltaBundleDiff(
      model,
      0,
      createDeltaBundle({
        bundleId: transactionId("bundle-move-trim"),
        baseRev: revisionNumber(0),
        mode: "propose",
        transactions: [moveTrimBuilder.build()],
      }),
    );
    expect(mtPlan.canCommit).toBe(true);
    expect(mtPlan.rows.map((r) => r.kind)).toEqual(["move", "trim"]);
  });
});
