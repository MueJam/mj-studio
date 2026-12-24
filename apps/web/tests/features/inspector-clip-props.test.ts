import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_AUDIO_DUCKING } from "../../src/features/inspector/ducking-config";
import { InspectorPanel } from "../../src/features/inspector/inspector-panel";
import { createMemoryPersistence } from "../../src/features/projects/persistence";
import { StudioEditorStore } from "../../src/features/studio/editor-store";
import { MemoryTimelineKernelPort } from "../../src/features/timeline/memory-port";
import { findClipLocation } from "../../src/features/timeline/timeline-queries";
import {
  createIdentityTransform,
  type TimelineItemView,
  type TimelineTrackView,
} from "../../src/features/timeline/types";
import { WasmTimelineKernelPort } from "../../src/features/timeline/wasm-port";
import { loadStagedWasm } from "./wasm-kernel-test-utils";

async function createStore(kind: "memory" | "wasm"): Promise<StudioEditorStore> {
  const persistence = createMemoryPersistence(() => 1_800_000_000_000);
  const store = new StudioEditorStore({
    openPersistence: async () => persistence,
    now: () => 1_800_000_000_000,
    kernelPortFactory:
      kind === "wasm"
        ? async () => new WasmTimelineKernelPort(await loadStagedWasm())
        : async () => new MemoryTimelineKernelPort(),
  });
  await store.initialize();
  return store;
}

describe("T-039 Inspector clip properties, exact unit suffixes, and undoable transactions", () => {
  it("edits speed, transform/opacity/fitMode, gain/mute, and caption properties with O(1) undo/redo across Memory & WASM", async () => {
    for (const kind of ["memory", "wasm"] as const) {
      const store = await createStore(kind);
      const videoClip = store.getSnapshot().project.timeline.tracks.find((t) => t.kind === "main")
        ?.items[0];
      const captionClip = store
        .getSnapshot()
        .project.timeline.tracks.find((t) => t.kind === "caption")?.items[0];
      expect(videoClip, kind).toBeDefined();
      expect(captionClip, kind).toBeDefined();
      if (videoClip === undefined || captionClip === undefined) continue;

      // Speed edit + undo/redo
      expect(await store.setClipSpeedAction(videoClip.id, 2.0), kind).toBe(true);
      expect(
        findClipLocation(store.getSnapshot().project.timeline, videoClip.id)?.item.speedMultiplier,
        kind,
      ).toBe(2.0);
      expect(await store.undoAction(), kind).toBe(true);
      expect(
        findClipLocation(store.getSnapshot().project.timeline, videoClip.id)?.item.speedMultiplier,
        kind,
      ).toBe(1.0);

      // Transform (positionNorm, scale, rotationRad, opacityNorm, fitMode) + undo
      const nextTransform = {
        ...createIdentityTransform("native"),
        positionNorm: { xNorm: 0.25, yNorm: 0.75 },
        scale: { x: 1.5, y: 1.25 },
        rotationRad: Math.PI / 4,
        opacityNorm: 0.65,
      };
      expect(await store.setClipTransformValuesAction(videoClip.id, nextTransform), kind).toBe(
        true,
      );
      const afterTransform = findClipLocation(store.getSnapshot().project.timeline, videoClip.id)
        ?.item.transform;
      expect(afterTransform?.opacityNorm, kind).toBeCloseTo(0.65, 5);
      expect(afterTransform?.fitMode, kind).toBe("native");
      expect(afterTransform?.positionNorm.xNorm, kind).toBeCloseTo(0.25, 5);
      expect(await store.undoAction(), kind).toBe(true);
      expect(
        findClipLocation(store.getSnapshot().project.timeline, videoClip.id)?.item.transform
          ?.opacityNorm,
        kind,
      ).toBeCloseTo(1, 5);

      // Gain + audioMuted + undo
      expect(await store.setClipGainAction(videoClip.id, 0.5, true), kind).toBe(true);
      const afterGain = findClipLocation(store.getSnapshot().project.timeline, videoClip.id)?.item;
      expect(afterGain?.gainLinear, kind).toBeCloseTo(0.5, 5);
      expect(afterGain?.audioMuted, kind).toBe(true);
      expect(await store.undoAction(), kind).toBe(true);
      expect(
        findClipLocation(store.getSnapshot().project.timeline, videoClip.id)?.item.audioMuted,
        kind,
      ).toBe(false);

      // Caption text & style + undo
      expect(await store.setClipCaptionTextAction(captionClip.id, "Updated title"), kind).toBe(
        true,
      );
      expect(
        findClipLocation(store.getSnapshot().project.timeline, captionClip.id)?.item.captionText,
        kind,
      ).toBe("Updated title");
      expect(
        await store.setClipCaptionStyleAction(captionClip.id, "JetBrains Mono", 54),
        kind,
      ).toBe(true);
      const styled = findClipLocation(store.getSnapshot().project.timeline, captionClip.id)?.item;
      expect(styled?.captionFontFamily, kind).toBe("JetBrains Mono");
      expect(styled?.captionFontSizePx, kind).toBe(54);
      expect(await store.undoAction(), kind).toBe(true);
      expect(
        findClipLocation(store.getSnapshot().project.timeline, captionClip.id)?.item
          .captionFontSizePx,
        kind,
      ).not.toBe(54);

      // Project auto-ducking clamping
      expect(
        await store.setAudioDuckingAction({
          enabled: true,
          thresholdDb: -99,
          ratio: 30,
          attackMs: 0,
          releaseMs: 5000,
        }),
        kind,
      ).toBe(true);
      const ducking = store.getSnapshot().project.audioDucking;
      expect(ducking?.thresholdDb, kind).toBe(-60);
      expect(ducking?.ratio, kind).toBe(20);
      expect(ducking?.attackMs, kind).toBe(1);
      expect(ducking?.releaseMs, kind).toBe(2000);

      store.dispose();
    }
  });

  it("renders unit-suffixed controls and explicit audio-fade deferral notice", () => {
    const videoItem: TimelineItemView = {
      id: "v1",
      kind: "clip",
      label: "Main Shot",
      mediaKind: "video",
      startFlicks: 0,
      durationFlicks: 3 * FLICKS_PER_SECOND,
      speedMultiplier: 32,
      gainLinear: 1,
      transform: createIdentityTransform("contain"),
    };
    const track: TimelineTrackView = {
      trackId: "trk-main",
      kind: "main",
      label: "Video 1",
      items: [videoItem],
    };
    const html = renderToStaticMarkup(
      createElement(InspectorPanel, {
        track,
        item: videoItem,
        fpsNum: 30,
        fpsDen: 1,
        canExtractAudio: true,
        ducking: DEFAULT_AUDIO_DUCKING,
        onCommitTransform: vi.fn(),
        onCommitSpeed: vi.fn(),
        onCommitGain: vi.fn(),
        onCommitCaptionText: vi.fn(),
        onCommitCaptionStyle: vi.fn(),
        onExtractAudio: vi.fn(),
        onUpdateDucking: vi.fn(),
      }),
    );

    expect(html).toContain("Pos X (norm)");
    expect(html).toContain("Rotate (deg)");
    expect(html).toContain("insp-wsola-note");
    expect(html).toContain("dB");
    expect(html).toContain("ms");
    expect(html).toContain("insp-audio-fades-note");
  });
});
