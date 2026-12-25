import { gzipSync } from "node:zlib";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { CborWriter } from "../../../src/studio-runtime/timeline/cbor-codec";
import {
  decodeTimelineSnapshotCbor,
  encodeInsertOpsCbor,
  encodeTimelineSnapshotCbor,
} from "../../../src/studio-runtime/timeline/cbor-snapshot";
import { materializeTimelineModel } from "../../../src/studio-runtime/timeline/materialize";
import {
  createIdentityTransform,
  type TimelineViewModel,
} from "../../../src/studio-runtime/timeline/types";
import { loadStagedWasm, stagedWasmBytes, stagedWasmExists } from "./wasm-kernel-test-utils";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SEC = FLICKS_PER_SECOND;

function sampleModel(): TimelineViewModel {
  return materializeTimelineModel(
    {
      durationFlicks: 8 * SEC,
      fpsNum: 30,
      fpsDen: 1,
      widthPx: 1920,
      heightPx: 1080,
      colorSpace: "rec709",
      audioSampleRateHz: 48_000,
      tracks: [
        {
          trackId: "trk-main",
          kind: "main",
          label: "Main",
          muted: false,
          locked: false,
          hidden: false,
          items: [
            {
              id: "v1",
              kind: "clip",
              label: "Video One",
              startFlicks: 0,
              durationFlicks: 4 * SEC,
              mediaKind: "video",
              assetId: SHA_A,
              masterWidthPx: 1920,
              masterHeightPx: 1080,
              sourceInFlicks: 0,
              speedMultiplier: 1,
              gainLinear: 0.8,
              audioMuted: false,
              hasEmbeddedAudio: true,
              colorSpace: "rec709",
              transform: createIdentityTransform("cover"),
            },
            {
              id: "img1",
              kind: "clip",
              label: "Still",
              startFlicks: 4 * SEC,
              durationFlicks: 2 * SEC,
              mediaKind: "image",
              assetId: SHA_B,
              masterWidthPx: 1280,
              masterHeightPx: 720,
              sourceInFlicks: 0,
              transform: createIdentityTransform("contain"),
            },
            {
              id: "g1",
              kind: "gap",
              label: "Gap",
              startFlicks: 6 * SEC,
              durationFlicks: SEC,
            },
          ],
        },
        {
          trackId: "trk-overlay",
          kind: "overlay",
          label: "Overlay",
          muted: true,
          locked: false,
          hidden: false,
          items: [
            {
              id: "ov1",
              kind: "clip",
              label: "Overlay",
              startFlicks: 1 * SEC,
              durationFlicks: 2 * SEC,
              mediaKind: "video",
              assetId: SHA_A,
              masterWidthPx: 1920,
              masterHeightPx: 1080,
              sourceInFlicks: 0,
              speedMultiplier: 1,
              gainLinear: 1,
              audioMuted: false,
              hasEmbeddedAudio: true,
              colorSpace: "rec709",
              transform: createIdentityTransform("contain"),
            },
          ],
        },
        {
          trackId: "trk-audio",
          kind: "audio",
          label: "Audio",
          muted: false,
          locked: true,
          hidden: false,
          items: [
            {
              id: "a1",
              kind: "clip",
              label: "Audio Bed",
              startFlicks: 0,
              durationFlicks: 5 * SEC,
              mediaKind: "audio",
              assetId: SHA_B,
              sourceInFlicks: SEC / 2,
              speedMultiplier: 1.5,
              gainLinear: 0.5,
              sampleRateHz: 48_000,
              audioRole: "music",
              hasEmbeddedAudio: true,
              transform: createIdentityTransform("native"),
            },
          ],
        },
        {
          trackId: "trk-caption",
          kind: "caption",
          label: "Captions",
          muted: false,
          locked: false,
          hidden: true,
          items: [
            {
              id: "c1",
              kind: "clip",
              label: "Hello",
              startFlicks: SEC,
              durationFlicks: 2 * SEC,
              mediaKind: "caption",
              captionText: "Hello ✓ مرحبا",
              captionFontFamily: "Inter",
              captionFontSizePx: 48,
              hasEmbeddedAudio: false,
              assetId: SHA_A,
              sourceInFlicks: 0,
              transform: createIdentityTransform("native"),
              anchor: { clipId: "v1", sourcePtsFlicks: SEC },
            },
          ],
        },
      ],
    },
    [],
  );
}

function v1SnapshotWithoutHidden(): Uint8Array {
  const w = new CborWriter();
  w.map([
    [
      "config",
      () =>
        w.map([
          ["fps_den", () => w.unsigned(1)],
          ["fps_num", () => w.unsigned(30)],
          ["width_px", () => w.unsigned(1920)],
          ["height_px", () => w.unsigned(1080)],
          ["color_space", () => w.text("rec709")],
          ["audio_sample_rate_hz", () => w.unsigned(48_000)],
        ]),
    ],
    [
      "tracks",
      () => {
        w.arrayHeader(1);
        w.map([
          ["kind", () => w.text("main")],
          ["name", () => w.text("Main")],
          ["items", () => w.arrayHeader(0)],
          ["muted", () => w.bool(false)],
          ["locked", () => w.bool(false)],
          ["track_id", () => w.text("trk-main")],
        ]);
      },
    ],
    ["schema_ver", () => w.unsigned(1)],
  ]);
  return w.toBytes();
}

describe("T-038 canonical CBOR snapshot Rust<->TS parity", () => {
  it("encodes a v1 fixture without hidden key and defaults hidden=false", async () => {
    const bytes = v1SnapshotWithoutHidden();
    const decoded = decodeTimelineSnapshotCbor(bytes);
    expect(decoded.tracks[0]?.hidden).toBe(false);
    const wasm = await loadStagedWasm();
    const kernel = wasm.WasmTimelineKernel.from_snapshot_cbor(bytes);
    try {
      const canonical = kernel.canonical_snapshot_cbor();
      const tsModel = decodeTimelineSnapshotCbor(canonical);
      expect(tsModel.tracks[0]?.hidden).toBe(false);
      const reencoded = encodeTimelineSnapshotCbor(tsModel);
      expect(Array.from(reencoded)).toEqual(Array.from(canonical));
      expect(encodeTimelineSnapshotCbor(decoded)).toEqual(reencoded);
    } finally {
      kernel.free();
    }
  });

  it("matches Rust canonical_snapshot_cbor byte-for-byte and doc_hash_hex", async () => {
    const wasm = await loadStagedWasm();
    const model = sampleModel();
    const tsBytes = encodeTimelineSnapshotCbor(model);
    const kernel = wasm.WasmTimelineKernel.from_snapshot_cbor(tsBytes);
    try {
      const rustBytes = kernel.canonical_snapshot_cbor();
      expect(Array.from(rustBytes)).toEqual(Array.from(tsBytes));
      const hashA = kernel.doc_hash_hex();
      expect(hashA).toMatch(/^[0-9a-f]{64}$/);
      const roundTrip = wasm.WasmTimelineKernel.from_snapshot_cbor(rustBytes);
      try {
        expect(roundTrip.canonical_snapshot_cbor()).toEqual(rustBytes);
        expect(roundTrip.doc_hash_hex()).toBe(hashA);
      } finally {
        roundTrip.free();
      }
      const decoded = decodeTimelineSnapshotCbor(rustBytes);
      expect(decoded.tracks.find((track) => track.trackId === "trk-caption")?.hidden).toBe(true);
      expect(decoded.tracks.find((track) => track.trackId === "trk-audio")?.locked).toBe(true);
      expect(decoded.tracks.find((track) => track.trackId === "trk-overlay")?.muted).toBe(true);
    } finally {
      kernel.free();
    }
  });

  it("encodes canonical KernelOp CBOR batch accepted by apply_command_cbor", async () => {
    const wasm = await loadStagedWasm();
    const base: TimelineViewModel = {
      durationFlicks: SEC,
      fpsNum: 30,
      fpsDen: 1,
      tracks: [
        { trackId: "trk-main", kind: "main", label: "Main", items: [] },
        {
          trackId: "trk-overlay",
          kind: "overlay",
          label: "Overlay",
          items: [],
        },
      ],
    };
    const baseMain = base.tracks[0];
    const baseOverlay = base.tracks[1];
    if (baseMain === undefined || baseOverlay === undefined) return;
    const bytes = encodeTimelineSnapshotCbor(base);
    const kernel = wasm.WasmTimelineKernel.from_snapshot_cbor(bytes);
    try {
      const clip = materializeTimelineModel(
        {
          ...base,
          tracks: [
            baseMain,
            {
              ...baseOverlay,
              items: [
                {
                  id: "ov-new",
                  kind: "clip",
                  label: "Pasted",
                  startFlicks: 2 * SEC,
                  durationFlicks: SEC,
                  mediaKind: "video",
                  assetId: SHA_A,
                  masterWidthPx: 1920,
                  masterHeightPx: 1080,
                  sourceInFlicks: 0,
                  speedMultiplier: 1,
                  hasEmbeddedAudio: true,
                  transform: createIdentityTransform("contain"),
                  colorSpace: "rec709",
                },
              ],
            },
          ],
        },
        [],
      );
      const pastedItem = clip.tracks[1]?.items[0];
      if (pastedItem === undefined) return;
      const ops = encodeInsertOpsCbor(
        [
          {
            op: "insert_clip",
            trackId: "trk-overlay",
            trackKind: "overlay",
            item: pastedItem,
          },
        ],
        [],
      );
      const before = kernel.doc_hash_hex();
      kernel.apply_command_cbor(ops);
      expect(kernel.doc_hash_hex()).not.toBe(before);
      const decoded = decodeTimelineSnapshotCbor(kernel.canonical_snapshot_cbor());
      expect(decoded.tracks.find((t) => t.trackId === "trk-overlay")?.items[0]?.id).toBe("ov-new");
      expect(kernel.undo()).toBe(true);
      expect(kernel.doc_hash_hex()).toBe(before);
      expect(kernel.redo()).toBe(true);
    } finally {
      kernel.free();
    }
  });

  it("keeps staged WASM gzip under the exact 256000-byte gate", () => {
    expect(stagedWasmExists()).toBe(true);
    const bytes = stagedWasmBytes();
    expect(bytes).not.toBeNull();
    if (bytes === null) return;
    expect(gzipSync(bytes).byteLength).toBeLessThanOrEqual(256_000);
  });
});
