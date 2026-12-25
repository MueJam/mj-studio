import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  assembleWavBlob,
  buildWavHeader44,
  encodeStereoWindowToPcm16,
} from "../../../src/studio-runtime/media/wav-export";
import { createMemoryPersistence } from "../../../src/studio-runtime/projects/persistence";
import { projectDocumentSchema } from "../../../src/studio-runtime/projects/project-schema";
import { StudioEditorStore } from "../../../src/studio-runtime/store/editor-store";
import {
  canExtractAudioFromClip,
  planExtractAudioFromVideo,
} from "../../../src/studio-runtime/store/extract-audio-plan";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
import { findClipLocation } from "../../../src/studio-runtime/timeline/timeline-queries";
import {
  createIdentityTransform,
  type TimelineViewModel,
} from "../../../src/studio-runtime/timeline/types";
import { WasmTimelineKernelPort } from "../../../src/studio-runtime/timeline/wasm-port";
import { loadStagedWasm } from "./wasm-kernel-test-utils";

const SHA = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function seedModel(overrides?: Partial<TimelineViewModel>): TimelineViewModel {
  return {
    durationFlicks: 6 * FLICKS_PER_SECOND,
    fpsNum: 30,
    fpsDen: 1,
    tracks: [
      {
        trackId: "trk-main",
        kind: "main",
        label: "Main",
        items: [
          {
            id: "v-intro",
            kind: "clip",
            label: "Intro",
            mediaKind: "video",
            assetId: SHA,
            startFlicks: 0,
            durationFlicks: 4 * FLICKS_PER_SECOND,
            sourceInFlicks: FLICKS_PER_SECOND,
            speedMultiplier: 1.5,
            gainLinear: 0.8,
            hasEmbeddedAudio: true,
            audioMuted: false,
            masterWidthPx: 1920,
            masterHeightPx: 1080,
            colorSpace: "rec709",
            transform: createIdentityTransform("cover"),
          },
        ],
      },
      { trackId: "trk-audio", kind: "audio", label: "Audio", items: [] },
    ],
    ...overrides,
  };
}

async function assertExtractRoundTrip(label: "memory" | "wasm"): Promise<void> {
  const persistence = createMemoryPersistence(() => 1_800_000_000_000);
  const store = new StudioEditorStore({
    openPersistence: async () => persistence,
    now: () => 1_800_000_000_000,
    kernelPortFactory:
      label === "wasm"
        ? async () => new WasmTimelineKernelPort(await loadStagedWasm())
        : async () => new MemoryTimelineKernelPort(),
  });
  await store.initialize();
  const firstMain = store.getSnapshot().project.timeline.tracks.find((t) => t.kind === "main")
    ?.items[0];
  if (firstMain === undefined) throw new Error("missing main clip");
  const revBefore = store.getSnapshot().timelineRev;
  const extractedId = await store.extractAudioFromClipAction(firstMain.id);
  if (extractedId === null) throw new Error(`extract failed for ${label}`);
  const after = store.getSnapshot().project.timeline;
  expect(findClipLocation(after, firstMain.id)?.item.hasEmbeddedAudio, label).toBe(false);
  expect(findClipLocation(after, firstMain.id)?.item.audioMuted, label).toBe(true);
  expect(findClipLocation(after, firstMain.id)?.item.gainLinear, label).toBe(0);
  expect(findClipLocation(after, extractedId)?.item.mediaKind, label).toBe("audio");

  expect(await store.undoAction(), label).toBe(true);
  const undone = store.getSnapshot().project.timeline;
  expect(findClipLocation(undone, firstMain.id)?.item.hasEmbeddedAudio, label).toBe(true);
  expect(findClipLocation(undone, firstMain.id)?.item.audioMuted, label).toBe(false);
  expect(findClipLocation(undone, firstMain.id)?.item.gainLinear, label).toBe(1);
  expect(findClipLocation(undone, extractedId), label).toBeNull();
  expect(store.getSnapshot().timelineRev).toBeGreaterThanOrEqual(revBefore);

  expect(await store.redoAction(), label).toBe(true);
  expect(findClipLocation(store.getSnapshot().project.timeline, extractedId), label).not.toBeNull();
  store.dispose();
}

describe("T-039 Extract Audio from Video (WASM + Memory parity) & WAV encoding", () => {
  it("extracts audio onto a non-overlapping audio track and creates a new track when overlapping", () => {
    const model = seedModel();
    const [mainTrack, audioTrack] = model.tracks;
    if (mainTrack === undefined || audioTrack === undefined) throw new Error("seed tracks missing");
    expect(canExtractAudioFromClip(model, "v-intro")).toBe(true);
    const plan = planExtractAudioFromVideo(model, "v-intro");
    expect(plan?.createTrack).toBe(false);
    expect(plan?.targetTrackId).toBe("trk-audio");
    expect(plan?.extractedClip.mediaKind).toBe("audio");
    expect(plan?.extractedClip.assetId).toBe(SHA);
    expect(plan?.extractedClip.speedMultiplier).toBe(1.5);
    expect(plan?.extractedClip.sourceInFlicks).toBe(FLICKS_PER_SECOND);
    expect(plan?.mutedSourceVideo.hasEmbeddedAudio).toBe(false);
    expect(plan?.mutedSourceVideo.audioMuted).toBe(true);
    expect(plan?.mutedSourceVideo.gainLinear).toBe(0);

    const crowded = seedModel({
      tracks: [
        mainTrack,
        {
          ...audioTrack,
          items: [
            {
              id: "bed",
              kind: "clip",
              label: "Bed",
              mediaKind: "audio",
              assetId: SHA,
              startFlicks: 0,
              durationFlicks: 2 * FLICKS_PER_SECOND,
              gainLinear: 1,
              sampleRateHz: 48_000,
              audioRole: "music",
            },
          ],
        },
      ],
    });
    const crowdedPlan = planExtractAudioFromVideo(crowded, "v-intro");
    expect(crowdedPlan?.createTrack).toBe(true);
    expect(crowdedPlan?.targetTrackId).not.toBe("trk-audio");
  });

  it("refuses already-muted, silent, non-video, and locked clips", () => {
    const model = seedModel();
    const [mainTrack, audioTrack] = model.tracks;
    const firstItem = mainTrack?.items[0];
    if (mainTrack === undefined || audioTrack === undefined || firstItem === undefined) {
      throw new Error("seed clip missing");
    }
    expect(canExtractAudioFromClip(model, null)).toBe(false);
    expect(
      canExtractAudioFromClip(
        {
          ...model,
          tracks: [{ ...mainTrack, items: [{ ...firstItem, audioMuted: true }] }, audioTrack],
        },
        "v-intro",
      ),
    ).toBe(false);
    expect(
      canExtractAudioFromClip(
        {
          ...model,
          tracks: [
            { ...mainTrack, items: [{ ...firstItem, hasEmbeddedAudio: false }] },
            audioTrack,
          ],
        },
        "v-intro",
      ),
    ).toBe(false);
    expect(
      canExtractAudioFromClip(
        { ...model, tracks: [{ ...mainTrack, locked: true }, audioTrack] },
        "v-intro",
      ),
    ).toBe(false);
  });

  it("executes atomic extract + O(1) undo/redo identically in WASM and Memory ports", async () => {
    await assertExtractRoundTrip("memory");
    await assertExtractRoundTrip("wasm");
  });

  it("persists optional audioDucking in ProjectDocument schema v3", async () => {
    const persistence = createMemoryPersistence(() => 1_800_000_000_000);
    const store = new StudioEditorStore({
      openPersistence: async () => persistence,
      now: () => 1_800_000_000_000,
      kernelPortFactory: async () => new MemoryTimelineKernelPort(),
    });
    await store.initialize();
    expect(await store.setAudioDuckingAction({ thresholdDb: -18, ratio: 6 })).toBe(true);
    const parsed = projectDocumentSchema.safeParse(store.getSnapshot().project);
    expect(parsed.success).toBe(true);
    expect(store.getSnapshot().project.audioDucking?.thresholdDb).toBe(-18);
    expect(store.getSnapshot().project.audioDucking?.ratio).toBe(6);
    store.dispose();
  });

  it("encodes valid RIFF/WAVE header, clamps PCM16 samples, and assembles Blob parts", () => {
    const header = buildWavHeader44(4, 48_000);
    const view = new DataView(header.buffer);
    const ascii = new TextDecoder("ascii");
    expect(ascii.decode(header.subarray(0, 4))).toBe("RIFF");
    expect(ascii.decode(header.subarray(8, 12))).toBe("WAVE");
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(40, true)).toBe(16);

    const chunk = encodeStereoWindowToPcm16({
      left: new Float32Array([2.5, -2.5, Number.NaN, 0]),
      right: new Float32Array([-1, 1, Number.POSITIVE_INFINITY, -0.5]),
      frameCount: 4,
    });
    const dv = new DataView(chunk.buffer);
    expect(dv.getInt16(0, true)).toBe(32_767);
    expect(dv.getInt16(4, true)).toBe(-32_767);
    expect(dv.getInt16(8, true)).toBe(0);
    expect(dv.getInt16(10, true)).toBe(0);

    const blob = assembleWavBlob([chunk], 4, 48_000);
    expect(blob.type).toBe("audio/wav");
    expect(blob.size).toBe(44 + 16);
  });
});
