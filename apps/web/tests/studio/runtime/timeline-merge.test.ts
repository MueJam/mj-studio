import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { createMemoryPersistence } from "../../../src/studio-runtime/projects/persistence";
import { StudioEditorStore } from "../../../src/studio-runtime/store/editor-store";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
import { planMergeWithNeighbor } from "../../../src/studio-runtime/timeline/timeline-merge-plan";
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
    createProjectId: () => "project-merge-test",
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

describe("Merge / join neighboring clips", () => {
  it("joins different-source Main clips by closing the gap between them, with exact undo", async () => {
    const store = await makeStore();
    expect(await store.moveClipAction("clip-broll", "trk-main", 9 * SEC)).toBe(true);
    const withGap = track(store, "trk-main")?.items ?? [];
    expect(withGap.find((item) => item.kind === "gap")?.durationFlicks).toBe(3 * SEC);

    const result = await store.mergeClipWithNeighborAction("clip-intro");
    expect(result).toMatchObject({ ok: true, keptClipId: "clip-intro" });
    expect(result.message).toContain("Joined");
    const joined = track(store, "trk-main")?.items ?? [];
    expect(joined.map((item) => [item.id, item.startFlicks, item.durationFlicks])).toEqual([
      ["clip-intro", 0, 6 * SEC],
      ["clip-broll", 6 * SEC, 5 * SEC],
    ]);

    expect(await store.undoAction()).toBe(true);
    const restored = track(store, "trk-main")?.items ?? [];
    expect(restored.some((item) => item.kind === "gap" && item.durationFlicks === 3 * SEC)).toBe(
      true,
    );
    expect(restored.find((item) => item.id === "clip-broll")?.startFlicks).toBe(9 * SEC);
    store.dispose();
  });

  it("combines continuous same-source video halves after a split and restores with undo", async () => {
    const store = await makeStore();
    const rightId = await store.splitClipAction("clip-broll", 8 * SEC);
    expect(rightId).not.toBeNull();
    expect(track(store, "trk-main")?.items.map((item) => item.id)).toEqual([
      "clip-intro",
      "clip-broll",
      rightId,
    ]);
    const result = await store.mergeClipWithNeighborAction("clip-broll");
    expect(result).toMatchObject({ ok: true, keptClipId: "clip-broll" });
    expect(result.message).toContain("Merged");
    const merged = track(store, "trk-main")?.items ?? [];
    expect(merged.map((item) => [item.id, item.startFlicks, item.durationFlicks])).toEqual([
      ["clip-intro", 0, 6 * SEC],
      ["clip-broll", 6 * SEC, 5 * SEC],
    ]);

    expect(await store.undoAction()).toBe(true);
    expect(track(store, "trk-main")?.items.map((item) => item.id)).toEqual([
      "clip-intro",
      "clip-broll",
      rightId,
    ]);
    store.dispose();
  });

  it("joins overlapping audio clips and combines split audio halves", async () => {
    const store = await makeStore();
    expect(await store.addBinItemToTimelineAction("clip-music", 2 * SEC)).toBe(true);
    const audioBefore = track(store, "trk-audio")?.items ?? [];
    expect(audioBefore.map((item) => item.startFlicks)).toEqual([0, 2 * SEC]);
    const overlapId = audioBefore.find((item) => item.id !== "clip-music")?.id ?? "";
    const joined = await store.mergeClipWithNeighborAction("clip-music");
    expect(joined).toMatchObject({ ok: true, keptClipId: "clip-music" });
    const audioAfter = track(store, "trk-audio")?.items ?? [];
    const moved = audioAfter.find((item) => item.id === overlapId);
    expect(moved?.startFlicks).toBe(11 * SEC);
    expect(audioAfter.find((item) => item.id === "clip-music")?.durationFlicks).toBe(11 * SEC);

    // Split the original audio bed and merge the continuous halves back into one clip.
    const rightId = await store.splitClipAction("clip-music", 4 * SEC);
    expect(rightId).not.toBeNull();
    expect(planMergeWithNeighbor(timeline(store), "clip-music")).toMatchObject({
      ok: true,
      kind: "combine",
      keptClipId: "clip-music",
    });
    const combined = await store.mergeClipWithNeighborAction("clip-music");
    expect(combined).toMatchObject({ ok: true, keptClipId: "clip-music" });
    const audioFinal = track(store, "trk-audio")?.items ?? [];
    expect(audioFinal.some((item) => item.id === rightId)).toBe(false);
    expect(audioFinal.find((item) => item.id === "clip-music")?.durationFlicks).toBe(11 * SEC);
    store.dispose();
  });

  it("explains why touching unrelated clips cannot combine into one", async () => {
    const store = await makeStore();
    const result = await store.mergeClipWithNeighborAction("clip-intro");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("already touch");
    expect(store.getSnapshot().notice?.tone).toBe("error");
    store.dispose();
  });
});
