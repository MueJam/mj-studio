import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { createMemoryPersistence } from "../../../src/studio-runtime/projects/persistence";
import { StudioEditorStore } from "../../../src/studio-runtime/store/editor-store";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
import {
  computeMovePreview,
  type DragState,
} from "../../../src/studio-runtime/timeline/timeline-drag";
import { planMainFreeMove } from "../../../src/studio-runtime/timeline/timeline-main-layout";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineViewModel,
} from "../../../src/studio-runtime/timeline/types";
import { WasmTimelineKernelPort } from "../../../src/studio-runtime/timeline/wasm-port";
import { loadStagedWasm } from "./wasm-kernel-test-utils";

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

async function makeStore(
  kernelPortFactory?: () => Promise<MemoryTimelineKernelPort | WasmTimelineKernelPort>,
) {
  const persistence = createMemoryPersistence(() => NOW);
  const store = new StudioEditorStore({
    openPersistence: async () => persistence,
    now: () => NOW,
    createProjectId: () => "project-main-free-test",
    legacyStorage: makeStorage(),
    activeProjectStorage: makeStorage(),
    kernelPortFactory: kernelPortFactory ?? (async () => new MemoryTimelineKernelPort()),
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

function clip(store: StudioEditorStore, clipId: string): TimelineItemView | undefined {
  for (const candidate of timeline(store).tracks) {
    const found = candidate.items.find((item) => item.id === clipId);
    if (found !== undefined) return found;
  }
  return undefined;
}

describe("Main (Video 1) free mouse moves with explicit gaps", () => {
  it("plans a free Main move with gaps and falls back when overlapping another clip", () => {
    const track: TimelineTrackView = {
      trackId: "trk-main",
      kind: "main",
      label: "Video 1",
      items: [
        { id: "a", kind: "clip", label: "A", startFlicks: 0, durationFlicks: 6 * SEC },
        { id: "b", kind: "clip", label: "B", startFlicks: 6 * SEC, durationFlicks: 5 * SEC },
      ],
    };
    const takenIds = new Set(["a", "b"]);
    const free = planMainFreeMove({
      track,
      clipId: "b",
      startFlicks: 12 * SEC,
      takenIds,
    });
    expect(free?.startFlicks).toBe(12 * SEC);
    expect(free?.items.map((item) => [item.kind, item.startFlicks, item.durationFlicks])).toEqual([
      ["clip", 0, 6 * SEC],
      ["gap", 6 * SEC, 6 * SEC],
      ["clip", 12 * SEC, 5 * SEC],
    ]);
    expect(planMainFreeMove({ track, clipId: "b", startFlicks: 2 * SEC, takenIds })).toBeNull();
    const model: TimelineViewModel = {
      durationFlicks: 11 * SEC,
      fpsNum: 30,
      fpsDen: 1,
      tracks: [track],
    };
    const drag: DragState = {
      kind: "move",
      clipId: "b",
      mediaKind: "video",
      sourceTrackId: "trk-main",
      sourceTrackKind: "main",
      originalStart: 6 * SEC,
      originalDuration: 5 * SEC,
      originalSourceIn: 0,
      offsetFlicks: 0,
      speed: 1,
      targetTrackId: "trk-main",
      previewStart: 6 * SEC,
      previewDuration: 5 * SEC,
      previewSourceIn: 0,
    };
    const preview = computeMovePreview(drag, {
      model,
      zoomPxPerSec: 96,
      scrollLeftPx: 0,
      snapEnabled: false,
      targets: [],
      x: 12 * 96,
      y: 24 + 24,
      flicksAtPointer: 12 * SEC,
    });
    expect(preview.preview).toMatchObject({
      trackId: "trk-main",
      startFlicks: 12 * SEC,
      durationFlicks: 5 * SEC,
    });
  });

  it("moves Video 1 clips freely leaving gaps and preserves exact undo/redo (memory + WASM)", async () => {
    const memoryStore = await makeStore();
    expect(await memoryStore.moveClipAction("clip-broll", "trk-main", 12 * SEC)).toBe(true);
    const moved = track(memoryStore, "trk-main")?.items ?? [];
    expect(moved.map((item) => [item.kind, item.startFlicks, item.durationFlicks])).toEqual([
      ["clip", 0, 6 * SEC],
      ["gap", 6 * SEC, 6 * SEC],
      ["clip", 12 * SEC, 5 * SEC],
    ]);
    const afterMove = JSON.stringify(timeline(memoryStore));
    expect(await memoryStore.undoAction()).toBe(true);
    expect(clip(memoryStore, "clip-broll")?.startFlicks).toBe(6 * SEC);
    expect(track(memoryStore, "trk-main")?.items.some((item) => item.kind === "gap")).toBe(false);
    expect(await memoryStore.redoAction()).toBe(true);
    expect(JSON.stringify(timeline(memoryStore))).toBe(afterMove);
    memoryStore.dispose();

    const glue = await loadStagedWasm();
    const wasmStore = await makeStore(async () => new WasmTimelineKernelPort(glue));
    expect(wasmStore.getSnapshot().kernelKind).toBe("wasm");
    expect(await wasmStore.moveClipAction("clip-broll", "trk-main", 12 * SEC)).toBe(true);
    expect(wasmStore.getSnapshot().notice).toBeNull();
    const wasmMoved = track(wasmStore, "trk-main")?.items ?? [];
    expect(wasmMoved.map((item) => [item.kind, item.startFlicks, item.durationFlicks])).toEqual([
      ["clip", 0, 6 * SEC],
      ["gap", 6 * SEC, 6 * SEC],
      ["clip", 12 * SEC, 5 * SEC],
    ]);
    expect(wasmMoved.find((item) => item.id === "clip-broll")?.label).toBe("Desk B-Roll");
    expect(await wasmStore.undoAction()).toBe(true);
    expect(track(wasmStore, "trk-main")?.items.map((item) => item.id)).toEqual([
      "clip-intro",
      "clip-broll",
    ]);
    wasmStore.dispose();
  });

  it("leaves a gap when cutting or deleting a Video 1 clip instead of ripple-filling", async () => {
    const store = await makeStore();
    expect(store.copyClipAction("clip-intro")).toBe(true);
    expect(await store.cutClipAction("clip-intro")).toBe(true);
    const afterCut = track(store, "trk-main")?.items ?? [];
    expect(afterCut.some((item) => item.id === "clip-intro")).toBe(false);
    expect(afterCut.find((item) => item.kind === "gap")).toMatchObject({
      startFlicks: 0,
      durationFlicks: 6 * SEC,
    });
    expect(afterCut.find((item) => item.id === "clip-broll")?.startFlicks).toBe(6 * SEC);
    expect(await store.undoAction()).toBe(true);
    expect(track(store, "trk-main")?.items.map((item) => item.id)).toEqual([
      "clip-intro",
      "clip-broll",
    ]);
    store.dispose();
  });
});
