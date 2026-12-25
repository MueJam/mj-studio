import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { createMemoryPersistence } from "../../../src/studio-runtime/projects/persistence";
import { StudioEditorStore } from "../../../src/studio-runtime/store/editor-store";
import { computeTrackDisplayNames } from "../../../src/studio-runtime/store/studio-timeline-header-names";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
import { canDropClipOnTrack } from "../../../src/studio-runtime/timeline/timeline-drag";
import { findClipLocation } from "../../../src/studio-runtime/timeline/timeline-queries";
import type {
  TimelineTrackView,
  TimelineViewModel,
} from "../../../src/studio-runtime/timeline/types";

const NOW = 1_800_000_000_000;
const SEC = FLICKS_PER_SECOND;

function makeStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

async function makeStore() {
  const persistence = createMemoryPersistence(() => NOW);
  const store = new StudioEditorStore({
    openPersistence: async () => persistence,
    now: () => NOW,
    createProjectId: () => "project-cross-track-test",
    legacyStorage: makeStorage(),
    activeProjectStorage: makeStorage(),
    kernelPortFactory: async () => new MemoryTimelineKernelPort(),
  });
  await store.initialize();
  return store;
}

function timeline(store: StudioEditorStore): TimelineViewModel {
  return store.getSnapshot().project.timeline;
}

function track(store: StudioEditorStore, trackId: string): TimelineTrackView | undefined {
  return timeline(store).tracks.find((candidate) => candidate.trackId === trackId);
}

describe("Free video moves across Main and overlay tracks", () => {
  it("allows visual clips on Main, overlay, and main-return drops while rejecting audio/caption mismatches", () => {
    const target = (kind: TimelineTrackView["kind"]): TimelineTrackView => ({
      trackId: `t-${kind}`,
      kind,
      label: kind,
      items: [],
    });
    const videoDrag = {
      sourceTrackId: "trk-overlay",
      sourceTrackKind: "overlay" as const,
      mediaKind: "video" as const,
    };
    expect(canDropClipOnTrack(videoDrag, target("main"))).toBe(true);
    expect(canDropClipOnTrack(videoDrag, target("overlay"))).toBe(true);
    expect(canDropClipOnTrack(videoDrag, target("audio"))).toBe(false);
    expect(
      canDropClipOnTrack(
        { sourceTrackId: "trk-audio", sourceTrackKind: "audio", mediaKind: "audio" },
        target("audio"),
      ),
    ).toBe(true);
    expect(
      canDropClipOnTrack(
        { sourceTrackId: "trk-audio", sourceTrackKind: "audio", mediaKind: "audio" },
        target("main"),
      ),
    ).toBe(false);
    expect(
      canDropClipOnTrack(
        { sourceTrackId: "trk-caption", sourceTrackKind: "caption", mediaKind: "caption" },
        target("overlay"),
      ),
    ).toBe(false);
  });

  it("moves an overlay video onto Main (sliding past occupied spans) and back with undo", async () => {
    const store = await makeStore();
    expect(await store.moveClipAction("clip-ovl", "trk-main", 7 * SEC)).toBe(true);
    expect(findClipLocation(timeline(store), "clip-ovl")?.track.kind).toBe("main");
    expect(findClipLocation(timeline(store), "clip-ovl")?.item.startFlicks).toBe(11 * SEC);
    expect(track(store, "trk-overlay")?.items.some((item) => item.id === "clip-ovl")).toBe(false);
    const mainIds = track(store, "trk-main")?.items.map((item) => item.id);
    expect(mainIds).toEqual(["clip-intro", "clip-broll", "clip-ovl"]);

    expect(await store.undoAction()).toBe(true);
    expect(findClipLocation(timeline(store), "clip-ovl")?.track.kind).toBe("overlay");
    expect(findClipLocation(timeline(store), "clip-ovl")?.item.startFlicks).toBe(SEC);
    store.dispose();
  });

  it("moves Main clips freely onto overlay lanes with overlap and across stacked overlay tracks", async () => {
    const store = await makeStore();
    expect(await store.moveClipAction("clip-broll", "trk-overlay", 2 * SEC)).toBe(true);
    const overlay = track(store, "trk-overlay")?.items ?? [];
    expect(overlay.map((item) => [item.id, item.startFlicks])).toEqual([
      ["clip-ovl", SEC],
      ["clip-broll", 2 * SEC],
    ]);
    expect(track(store, "trk-main")?.items.map((item) => item.id)).toEqual(["clip-intro"]);

    const secondOverlayId = await store.addTrackAction("overlay");
    expect(secondOverlayId).toBe("trk-overlay-1");
    expect(await store.moveClipAction("clip-broll", "trk-overlay-1", 0)).toBe(true);
    expect(track(store, "trk-overlay")?.items.map((item) => item.id)).toEqual(["clip-ovl"]);
    expect(track(store, "trk-overlay-1")?.items[0]).toMatchObject({
      id: "clip-broll",
      startFlicks: 0,
    });

    expect(await store.undoAction()).toBe(true);
    expect(findClipLocation(timeline(store), "clip-broll")?.track.trackId).toBe("trk-overlay");
    expect(await store.undoAction()).toBe(true);
    expect(track(store, "trk-overlay-1")).toBeUndefined();
    expect(await store.undoAction()).toBe(true);
    expect(track(store, "trk-overlay")?.items.some((item) => item.id === "clip-ovl")).toBe(true);
    expect(track(store, "trk-main")?.items.some((item) => item.id === "clip-broll")).toBe(true);
    store.dispose();
  });

  it("numbers every audio/caption layer and lets layers reorder durably across kernel edits", async () => {
    const store = await makeStore();
    expect(await store.addTrackAction("audio")).toBe("trk-audio-1");
    const labels = () =>
      timeline(store).tracks.map((item) =>
        computeTrackDisplayNames(timeline(store).tracks).get(item.trackId),
      );
    expect(labels()).toEqual(["Video 2", "Video 1", "Audio 1", "Audio 2", "Captions 1"]);
    // Move the second audio layer up so it sits directly under the first Audio layer.
    expect(await store.moveTrackOrderAction("trk-audio-1", "up")).toBe(true);
    expect(timeline(store).tracks.map((item) => item.trackId)).toEqual([
      "trk-overlay",
      "trk-main",
      "trk-audio-1",
      "trk-audio",
      "trk-caption",
    ]);
    // Display numbers follow top-to-bottom lane order, so the moved layer becomes Audio 1.
    expect(labels()).toEqual(["Video 2", "Video 1", "Audio 1", "Audio 2", "Captions 1"]);
    // Even after a kernel round-trip edit, the custom layer order stays fixed.
    expect(await store.setClipGainAction("clip-music", 0.5)).toBe(true);
    expect(timeline(store).tracks.map((item) => item.trackId)).toEqual([
      "trk-overlay",
      "trk-main",
      "trk-audio-1",
      "trk-audio",
      "trk-caption",
    ]);
    // Move the remaining audio lane above Video 1, proving arbitrary custom stacking works too.
    expect(await store.moveTrackOrderAction("trk-audio", "up")).toBe(true);
    expect(await store.moveTrackOrderAction("trk-audio", "up")).toBe(true);
    expect(timeline(store).tracks.map((item) => item.trackId)).toEqual([
      "trk-overlay",
      "trk-audio",
      "trk-main",
      "trk-audio-1",
      "trk-caption",
    ]);
    expect(await store.moveTrackOrderAction("trk-overlay", "up")).toBe(false);
    store.dispose();
  });

  it("moves a dragged layer into another layer's slot and keeps numbering coherent", async () => {
    const store = await makeStore();
    expect(await store.addTrackAction("audio")).toBe("trk-audio-1");
    expect(await store.reorderTrackAction("trk-audio-1", "trk-audio")).toBe(true);
    const order = timeline(store).tracks.map((item) => item.trackId);
    expect(order).toEqual(["trk-overlay", "trk-main", "trk-audio-1", "trk-audio", "trk-caption"]);
    const names = computeTrackDisplayNames(timeline(store).tracks);
    expect(order.length).toBe(5);
    expect(order.map((id) => names.get(id))).toEqual([
      "Video 2",
      "Video 1",
      "Audio 1",
      "Audio 2",
      "Captions 1",
    ]);
    expect(await store.reorderTrackAction("trk-audio-1", "trk-audio-1")).toBe(false);
    expect(await store.reorderTrackAction("missing", "trk-audio")).toBe(false);
    store.dispose();
  });
});
