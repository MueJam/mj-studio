import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  decodeTimelineSnapshotCbor,
  encodeTimelineSnapshotCbor,
} from "../../../src/studio-runtime/timeline/cbor-snapshot";
import type { TimelineKernelPort } from "../../../src/studio-runtime/timeline/kernel-types";
import { TimelineKernelError } from "../../../src/studio-runtime/timeline/kernel-types";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
import type { TimelineViewModel } from "../../../src/studio-runtime/timeline/types";
import { WasmTimelineKernelPort } from "../../../src/studio-runtime/timeline/wasm-port";
import { loadStagedWasm } from "./wasm-kernel-test-utils";

const SEC = FLICKS_PER_SECOND;
const SHA = "c".repeat(64);

function emptyModel(): TimelineViewModel {
  return {
    durationFlicks: SEC,
    fpsNum: 30,
    fpsDen: 1,
    widthPx: 1920,
    heightPx: 1080,
    colorSpace: "rec709",
    audioSampleRateHz: 48_000,
    tracks: [
      { trackId: "trk-main", kind: "main", label: "Main", items: [] },
      { trackId: "trk-overlay", kind: "overlay", label: "Overlay", items: [] },
      { trackId: "trk-audio", kind: "audio", label: "Audio", items: [] },
      { trackId: "trk-caption", kind: "caption", label: "Captions", items: [] },
    ],
  };
}

function insertBaseClips(port: TimelineKernelPort): void {
  port.insertVideoClip({
    trackId: "trk-main",
    clipId: "v1",
    assetSha256: SHA,
    startFlicks: 0,
    durationFlicks: 4 * SEC,
    sourceInFlicks: 0,
    speed: 1,
    masterWidthPx: 1920,
    masterHeightPx: 1080,
    colorSpaceCode: 0,
  });
  port.insertVideoClip({
    trackId: "trk-overlay",
    clipId: "ov1",
    assetSha256: SHA,
    startFlicks: 0,
    durationFlicks: 2 * SEC,
    sourceInFlicks: 0,
    speed: 1,
    masterWidthPx: 1920,
    masterHeightPx: 1080,
    colorSpaceCode: 0,
  });
  port.insertAudioClip({
    trackId: "trk-audio",
    clipId: "a1",
    assetSha256: SHA,
    startFlicks: 0,
    durationFlicks: 3 * SEC,
    sourceInFlicks: 0,
    speed: 1,
    sampleRateHz: 48_000,
    gainLinear: 1,
    roleCode: 1,
  });
  port.insertCaptionClip({
    trackId: "trk-caption",
    clipId: "c1",
    text: "Hello",
    fontFamily: "Inter",
    fontSizePx: 48,
    startFlicks: SEC,
    durationFlicks: SEC,
    anchorParentId: "v1",
    anchorSourcePtsFlicks: SEC,
  });
}

function findClip(model: TimelineViewModel, id: string) {
  for (const track of model.tracks) {
    const found = track.items.find((item) => item.id === id);
    if (found !== undefined) return { track, item: found };
  }
  return null;
}

describe("T-038 WASM kernel ABI port", () => {
  it("drives all flat mutations, validates transform length, and preserves undo/redo hashes", async () => {
    const glue = await loadStagedWasm();
    const port = new WasmTimelineKernelPort(glue);
    expect(port.kind).toBe("wasm");
    port.loadSnapshotCbor(encodeTimelineSnapshotCbor(emptyModel()));
    insertBaseClips(port);
    port.setClipAnchor("ov1", "v1", 0);
    port.moveClipFree("ov1", "trk-overlay", 2 * SEC, 0);
    let decoded = decodeTimelineSnapshotCbor(port.canonicalSnapshotCbor());
    const ov1 = findClip(decoded, "ov1");
    expect(ov1?.item.startFlicks).toBe(2 * SEC);
    expect(ov1?.item.anchor).toBeUndefined();

    expect(() => port.moveClipFree("v1", "trk-overlay", 0, 0)).toThrow(TimelineKernelError);
    expect(() => port.moveClipFree("ov1", "trk-main", 0, 0)).toThrow(TimelineKernelError);

    port.setClipSpeed("a1", 1.5);
    port.setClipGain("a1", 0.5, undefined);
    port.setClipSpeed("ov1", 2);
    port.setClipCaptionText("c1", "Updated");
    port.setClipCaptionStyle("c1", "Inter", 64);
    decoded = decodeTimelineSnapshotCbor(port.canonicalSnapshotCbor());
    expect(findClip(decoded, "a1")?.item.speedMultiplier).toBe(1.5);
    expect(findClip(decoded, "a1")?.item.gainLinear).toBe(0.5);
    expect(findClip(decoded, "c1")?.item.captionText).toBe("Updated");
    expect(findClip(decoded, "c1")?.item.captionFontSizePx).toBe(64);

    expect(() => port.setClipTransform("ov1", [0, 0], 0)).toThrow(TimelineKernelError);
    expect(() => port.setClipTransform("ov1", [0.5, 0.5, 0.5, 0.5, 1, 1, 0, 1], 1)).not.toThrow();
    decoded = decodeTimelineSnapshotCbor(port.canonicalSnapshotCbor());
    expect(findClip(decoded, "ov1")?.item.transform?.fitMode).toBe("cover");

    // Duplicate an anchored overlay clip onto Main: Main copy must clear its anchor.
    port.setClipAnchor("ov1", "v1", 2 * SEC);
    port.duplicateClip("ov1", "ov1-main", "trk-main", 4 * SEC);
    decoded = decodeTimelineSnapshotCbor(port.canonicalSnapshotCbor());
    expect(findClip(decoded, "ov1-main")?.item.anchor).toBeUndefined();
    expect(findClip(decoded, "ov1")?.item.anchor).toBeDefined();

    // Track state including hidden, plus non-Main track remove.
    port.setTrackState("trk-overlay", true, false, true);
    port.addTrack("trk-extra", 1, "Extra");
    expect(() => port.removeTrack("trk-main")).toThrow(TimelineKernelError);
    port.removeTrack("trk-extra");
    decoded = decodeTimelineSnapshotCbor(port.canonicalSnapshotCbor());
    expect(decoded.tracks.find((track) => track.trackId === "trk-overlay")).toMatchObject({
      muted: true,
      hidden: true,
    });
    expect(decoded.tracks.some((track) => track.trackId === "trk-extra")).toBe(false);

    // Batch apply_command_cbor inserts a gap atomically; one undo restores the hash.
    const beforeBatch = port.docHashHex();
    port.insertClipsBatch(
      [
        {
          op: "insert_gap",
          trackId: "trk-main",
          item: {
            id: "g1",
            kind: "gap",
            label: "Gap",
            startFlicks: 6 * SEC,
            durationFlicks: SEC,
          },
        },
      ],
      [],
    );
    expect(port.docHashHex()).not.toBe(beforeBatch);
    expect(port.undo()).toBe(true);
    expect(port.docHashHex()).toBe(beforeBatch);
    expect(port.redo()).toBe(true);
    expect(port.canUndo()).toBe(true);
    expect(port.canRedo()).toBe(false);
    port.dispose();
  });

  it("keeps the in-memory fallback deterministic and canonical-CBOR equivalent", async () => {
    const glue = await loadStagedWasm();
    const wasm = new WasmTimelineKernelPort(glue);
    const memory = new MemoryTimelineKernelPort();
    const initial = encodeTimelineSnapshotCbor(emptyModel());
    wasm.loadSnapshotCbor(initial);
    memory.loadSnapshotCbor(initial);
    for (const port of [wasm, memory]) {
      insertBaseClips(port);
      port.insertCaptionClip({
        trackId: "trk-caption",
        clipId: "c3",
        text: "Right half",
        fontFamily: "Inter",
        fontSizePx: 42,
        startFlicks: 700_000_000,
        durationFlicks: SEC / 2,
        anchorParentId: "ov1",
        anchorSourcePtsFlicks: 700_000_000,
      });
      port.trimClipFree("c1", SEC, SEC / 2, 0, 0);
      port.moveClipFree("ov1", "trk-overlay", 2 * SEC, 0);
      port.trimClipFree("ov1", 2 * SEC, SEC, 0, 0);
      port.splitClipFree("ov1", 2 * SEC + 300_000_000, "ov1-right", 0);
      port.setTrackState("trk-audio", true, false, false);
      port.setClipSpeed("a1", 1.5);
      port.duplicateClip("ov1-right", "ov-dup", "trk-overlay", 5 * SEC);
    }
    expect(memory.canonicalSnapshotCbor()).toEqual(wasm.canonicalSnapshotCbor());
    expect(memory.docHashHex()).toMatch(/^[0-9a-f]{64}$/);
    wasm.dispose();
    memory.dispose();
  });
});
