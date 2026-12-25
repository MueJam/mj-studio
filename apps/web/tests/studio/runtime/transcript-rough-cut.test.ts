import { FLICKS_PER_SECOND, nonNegativeFlicks } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  compileDeleteWords,
  compileExciseSilences,
  compileReorderSegments,
  projectWordsOntoTimeline,
} from "../../../src/studio-runtime/extensions/transcript/rough-cut-compiler";
import type { TranscriptDocumentData } from "../../../src/studio-runtime/extensions/transcript/types";
import type { StudioMediaBinItem } from "../../../src/studio-runtime/stage/types";
import { encodeTimelineSnapshotCbor } from "../../../src/studio-runtime/timeline/cbor-snapshot";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
import type { TimelineViewModel } from "../../../src/studio-runtime/timeline/types";
import { createIdentityTransform } from "../../../src/studio-runtime/timeline/types";
import { WasmTimelineKernelPort } from "../../../src/studio-runtime/timeline/wasm-port";
import { loadStagedWasm } from "./wasm-kernel-test-utils";

const ASSET_SHA = "a".repeat(64);
const MS = FLICKS_PER_SECOND / 1_000;

function makeBin(): readonly StudioMediaBinItem[] {
  return [
    {
      id: "bin-v1",
      title: "Talk",
      kind: "video",
      durationFlicks: 10 * FLICKS_PER_SECOND,
      fitMode: "contain",
      speedMultiplier: 1,
      assetId: ASSET_SHA,
      widthPx: 1920,
      heightPx: 1080,
      hasAudio: true,
    },
  ];
}

function makeModel(speedMultiplier = 1, withAnchor = false): TimelineViewModel {
  const durationFlicks = Math.round((10 * FLICKS_PER_SECOND) / speedMultiplier);
  return {
    durationFlicks,
    fpsNum: 30,
    fpsDen: 1,
    tracks: [
      {
        trackId: "trk-main",
        kind: "main",
        label: "Video 1",
        items: [
          {
            id: "clip-1",
            kind: "clip",
            label: "Talk",
            sourceId: "bin-v1",
            assetId: ASSET_SHA,
            mediaKind: "video",
            startFlicks: 0,
            durationFlicks,
            sourceInFlicks: 0,
            speedMultiplier,
            masterWidthPx: 1920,
            masterHeightPx: 1080,
            colorSpace: "rec709",
            transform: createIdentityTransform("contain"),
            gainLinear: 1,
          },
        ],
      },
      ...(withAnchor
        ? [
            {
              trackId: "trk-cap",
              kind: "caption" as const,
              label: "Captions",
              items: [
                {
                  id: "cap-keep",
                  kind: "clip" as const,
                  label: "Keep",
                  mediaKind: "caption" as const,
                  captionText: "Hello",
                  captionFontFamily: "Inter",
                  captionFontSizePx: 42,
                  startFlicks: Math.round((7 * FLICKS_PER_SECOND) / speedMultiplier),
                  durationFlicks: FLICKS_PER_SECOND,
                  anchor: { clipId: "clip-1", sourcePtsFlicks: 7 * FLICKS_PER_SECOND },
                },
                {
                  id: "cap-drop",
                  kind: "clip" as const,
                  label: "Drop",
                  mediaKind: "caption" as const,
                  captionText: "Cut",
                  captionFontFamily: "Inter",
                  captionFontSizePx: 42,
                  startFlicks: Math.round((3 * FLICKS_PER_SECOND) / speedMultiplier),
                  durationFlicks: FLICKS_PER_SECOND,
                  anchor: { clipId: "clip-1", sourcePtsFlicks: 3 * FLICKS_PER_SECOND },
                },
              ],
            },
          ]
        : []),
    ],
  };
}

function makeTranscript(): TranscriptDocumentData {
  return {
    assetSha256: ASSET_SHA,
    language: "en",
    words: [
      {
        wordId: "w1",
        text: "Hello",
        startFlicks: nonNegativeFlicks(0),
        endFlicks: nonNegativeFlicks(2 * FLICKS_PER_SECOND),
        confidenceNorm: 0.99,
      },
      {
        wordId: "w2",
        text: "um",
        startFlicks: nonNegativeFlicks(2 * FLICKS_PER_SECOND),
        endFlicks: nonNegativeFlicks(4 * FLICKS_PER_SECOND),
        confidenceNorm: 0.95,
      },
      {
        wordId: "w3",
        text: "world",
        startFlicks: nonNegativeFlicks(6 * FLICKS_PER_SECOND),
        endFlicks: nonNegativeFlicks(9 * FLICKS_PER_SECOND),
        confidenceNorm: 0.98,
      },
    ],
    silences: [
      {
        startFlicks: nonNegativeFlicks(4 * FLICKS_PER_SECOND),
        endFlicks: nonNegativeFlicks(6 * FLICKS_PER_SECOND),
        peakDb: -55,
      },
      {
        startFlicks: nonNegativeFlicks(1 * FLICKS_PER_SECOND),
        endFlicks: nonNegativeFlicks(1 * FLICKS_PER_SECOND + 80 * MS),
        peakDb: -52,
      },
    ],
  };
}

describe("T-031 rough-cut compiler (bijective, Eq. 3 anchors & WASM/Memory parity)", () => {
  it("projects immutable source PTS words against live timeline clips and hides excised words", () => {
    const model = makeModel(2);
    const transcript = makeTranscript();
    const projected = projectWordsOntoTimeline(model, transcript);
    expect(projected).toHaveLength(3);
    expect(projected[1]?.timelineStartFlicks).toBe(FLICKS_PER_SECOND);
    expect(projected[1]?.timelineEndFlicks).toBe(2 * FLICKS_PER_SECOND);

    const cut = compileDeleteWords({ model, transcript, wordIds: ["w2"] });
    expect(cut.ok).toBe(true);
    if (!cut.ok) return;
    const nextModel: TimelineViewModel = {
      ...model,
      tracks: model.tracks.map((t) => {
        const up = cut.updates.find((u) => u.trackId === t.trackId);
        return up === undefined ? t : { ...t, items: up.items };
      }),
    };
    const after = projectWordsOntoTimeline(nextModel, transcript);
    expect(after.map((w) => w.word.wordId)).toEqual(["w1", "w3"]);
    expect(after[1]?.timelineStartFlicks).toBe(2 * FLICKS_PER_SECOND);
  });

  it("validates silence padding strictly in [30, 150] ms and skips too-short silences", () => {
    const model = makeModel(1);
    const transcript = makeTranscript();
    expect(
      compileExciseSilences({ model, transcript, paddingMs: 29, minSilenceDurationMs: 200 }).ok,
    ).toBe(false);
    expect(
      compileExciseSilences({ model, transcript, paddingMs: 151, minSilenceDurationMs: 200 }).ok,
    ).toBe(false);

    const res = compileExciseSilences({
      model,
      transcript,
      paddingMs: 100,
      minSilenceDurationMs: 200,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.excisedCount).toBe(1);
    const main = res.updates.find((u) => u.trackId === "trk-main");
    expect(main?.items).toHaveLength(2);
    expect(main?.items[0]?.durationFlicks).toBe(4 * FLICKS_PER_SECOND + 100 * MS);
    expect(main?.items[1]?.sourceInFlicks).toBe(6 * FLICKS_PER_SECOND - 100 * MS);
  });

  it("re-binds surviving Eq. 3 anchors and detaches orphaned anchors in one O(1) WASM + Memory batch", async () => {
    const model = makeModel(2, true);
    const binItems = makeBin();
    const transcript = makeTranscript();
    const res = compileDeleteWords({ model, transcript, wordIds: ["w2"] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const capUpdate = res.updates.find((u) => u.trackId === "trk-cap");
    const mainUpdate = res.updates.find((u) => u.trackId === "trk-main");
    expect(capUpdate).toBeDefined();
    const keptCap = capUpdate?.items.find((i) => i.id === "cap-keep");
    const droppedCap = capUpdate?.items.find((i) => i.id === "cap-drop");
    expect(keptCap?.anchor?.clipId).toBe(mainUpdate?.items[1]?.id);
    expect(keptCap?.anchor?.sourcePtsFlicks).toBe(7 * FLICKS_PER_SECOND);
    expect(keptCap?.startFlicks).toBe(
      (mainUpdate?.items[1]?.startFlicks ?? 0) +
        Math.round((7 * FLICKS_PER_SECOND - (mainUpdate?.items[1]?.sourceInFlicks ?? 0)) / 2),
    );
    expect(droppedCap?.anchor).toBeUndefined();

    const mem = new MemoryTimelineKernelPort();
    const wasm = new WasmTimelineKernelPort(await loadStagedWasm());
    const snapshot = encodeTimelineSnapshotCbor(model, binItems);
    mem.loadSnapshotCbor(snapshot);
    wasm.loadSnapshotCbor(snapshot);
    // MemoryTimelineKernelPort hashes with JS FNV-1a while WASM uses Rust BLAKE3: compare
    // canonical CBOR bytes across engines, and BLAKE3/FNV hash restoration within each engine.
    expect(wasm.canonicalSnapshotCbor()).toEqual(mem.canonicalSnapshotCbor());
    const memHash0 = mem.docHashHex();
    const wasmHash0 = wasm.docHashHex();

    mem.replaceTracksBatch(res.updates, binItems);
    wasm.replaceTracksBatch(res.updates, binItems);
    expect(wasm.canonicalSnapshotCbor()).toEqual(mem.canonicalSnapshotCbor());
    const memHash1 = mem.docHashHex();
    const wasmHash1 = wasm.docHashHex();
    expect(memHash1).not.toBe(memHash0);
    expect(wasmHash1).not.toBe(wasmHash0);

    expect(mem.undo()).toBe(true);
    expect(wasm.undo()).toBe(true);
    expect(mem.docHashHex()).toBe(memHash0);
    expect(wasm.docHashHex()).toBe(wasmHash0);
    expect(wasm.canonicalSnapshotCbor()).toEqual(mem.canonicalSnapshotCbor());

    expect(mem.redo()).toBe(true);
    expect(wasm.redo()).toBe(true);
    expect(mem.docHashHex()).toBe(memHash1);
    expect(wasm.docHashHex()).toBe(wasmHash1);
    wasm.dispose();
    mem.dispose();
  });

  it("reorders segments bijectively and keeps contiguous main packing", () => {
    const model = makeModel(1);
    const transcript = makeTranscript();
    const res = compileReorderSegments({
      model,
      transcript,
      orderedWordIds: ["w3", "w1"],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const main = res.updates.find((u) => u.trackId === "trk-main");
    expect(main?.items).toHaveLength(2);
    expect(main?.items[0]?.startFlicks).toBe(0);
    expect(main?.items[0]?.sourceInFlicks).toBe(6 * FLICKS_PER_SECOND);
    expect(main?.items[0]?.durationFlicks).toBe(3 * FLICKS_PER_SECOND);
    expect(main?.items[1]?.startFlicks).toBe(3 * FLICKS_PER_SECOND);
    expect(main?.items[1]?.sourceInFlicks).toBe(0);
    expect(main?.items[1]?.durationFlicks).toBe(2 * FLICKS_PER_SECOND);
  });

  it("refuses cuts when an anchored non-main track is locked and preserves other assets on reorder", () => {
    const base = makeModel(1, true);
    const lockedModel: TimelineViewModel = {
      ...base,
      tracks: base.tracks.map((t) => (t.kind === "caption" ? { ...t, locked: true } : t)),
    };
    const transcript = makeTranscript();
    const blocked = compileDeleteWords({ model: lockedModel, transcript, wordIds: ["w2"] });
    expect(blocked.ok).toBe(false);

    const multiAsset: TimelineViewModel = {
      ...base,
      tracks: base.tracks.map((t) =>
        t.kind === "main"
          ? {
              ...t,
              items: [
                ...t.items,
                {
                  id: "clip-other",
                  kind: "clip" as const,
                  label: "Other",
                  assetId: "b".repeat(64),
                  mediaKind: "video" as const,
                  startFlicks: 10 * FLICKS_PER_SECOND,
                  durationFlicks: 2 * FLICKS_PER_SECOND,
                  sourceInFlicks: 0,
                  speedMultiplier: 1,
                },
              ],
            }
          : t,
      ),
    };
    const reordered = compileReorderSegments({
      model: multiAsset,
      transcript,
      orderedWordIds: ["w3", "w1"],
    });
    expect(reordered.ok).toBe(true);
    if (!reordered.ok) return;
    const main = reordered.updates.find((u) => u.trackId === "trk-main");
    expect(main?.items.some((i) => i.id === "clip-other")).toBe(true);
  });
});
