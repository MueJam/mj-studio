import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { createMemoryPersistence } from "../../../src/studio-runtime/projects/persistence";
import { parseProjectImport } from "../../../src/studio-runtime/projects/project-migrations";
import { StudioEditorStore } from "../../../src/studio-runtime/store/editor-store";
import { MemoryTimelineKernelPort } from "../../../src/studio-runtime/timeline/memory-port";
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

async function makeStore() {
  const persistence = createMemoryPersistence(() => NOW);
  const store = new StudioEditorStore({
    openPersistence: async () => persistence,
    now: () => NOW,
    createProjectId: () => "project-timeline-test",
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

function clip(store: StudioEditorStore, clipId: string): TimelineItemView | undefined {
  for (const candidate of timeline(store).tracks) {
    const found = candidate.items.find((item) => item.id === clipId);
    if (found !== undefined) return found;
  }
  return undefined;
}

describe("T-038 kernel-backed timeline commands", () => {
  it("moves, trims, splits, duplicates, copies, cuts and pastes with exact undo/redo", async () => {
    const store = await makeStore();
    expect(store.getSnapshot().kernelKind).toBe("memory");

    const initialRaw = JSON.stringify(timeline(store));
    expect(await store.moveClipAction("clip-ovl", "trk-overlay", 2 * SEC)).toBe(true);
    expect(clip(store, "clip-ovl")?.startFlicks).toBe(2 * SEC);
    expect(store.getLastTransaction()?.ops.map((op) => op.op)).toEqual(["move_clip"]);
    expect(store.getSnapshot().canUndo).toBe(true);
    const afterFirstMove = JSON.stringify(timeline(store));
    expect(afterFirstMove).not.toBe(initialRaw);
    expect(await store.undoAction()).toBe(true);
    expect(clip(store, "clip-ovl")?.startFlicks).toBe(SEC);
    expect(await store.redoAction()).toBe(true);
    expect(JSON.stringify(timeline(store))).toBe(afterFirstMove);

    expect(await store.trimClipAction("clip-ovl", 2 * SEC, 2 * SEC, 0)).toBe(true);
    expect(clip(store, "clip-ovl")).toMatchObject({
      startFlicks: 2 * SEC,
      durationFlicks: 2 * SEC,
    });

    const rightId = await store.splitClipAction("clip-ovl", 3 * SEC);
    expect(rightId).not.toBeNull();
    if (rightId === null) return;
    const overlayItems = track(store, "trk-overlay")?.items ?? [];
    expect(overlayItems.filter((item) => item.kind === "clip")).toHaveLength(2);
    expect(clip(store, rightId)).toMatchObject({ startFlicks: 3 * SEC, durationFlicks: SEC });
    expect(await store.undoAction()).toBe(true);
    expect(track(store, "trk-overlay")?.items.some((item) => item.id === rightId)).toBe(false);
    expect(await store.redoAction()).toBe(true);
    expect(track(store, "trk-overlay")?.items.some((item) => item.id === rightId)).toBe(true);

    const duplicateId = await store.duplicateClipAction(rightId);
    expect(duplicateId).not.toBeNull();
    if (duplicateId === null) return;
    expect(clip(store, duplicateId)?.label).toBe("Lower Third");
    expect(store.getLastTransaction()?.ops[0]?.op).toBe("duplicate_clip");

    expect(store.copyClipAction("clip-ovl")).toBe(true);
    const beforePasteCount = track(store, "trk-overlay")?.items.length ?? 0;
    expect(await store.pasteClipboardAction(6 * SEC)).toBe(true);
    const pasted = track(store, "trk-overlay")?.items.find((item) => item.startFlicks === 6 * SEC);
    expect(pasted).toBeDefined();
    expect(track(store, "trk-overlay")?.items.length).toBe(beforePasteCount + 1);
    expect(store.getLastTransaction()?.ops.every((op) => op.op === "add_clip")).toBe(true);
    const pastedId = pasted?.id ?? "";
    expect(await store.cutClipAction(pastedId)).toBe(true);
    expect(clip(store, pastedId)).toBeUndefined();
    expect(await store.pasteClipboardAction(7 * SEC)).toBe(true);
    expect(track(store, "trk-overlay")?.items.some((item) => item.startFlicks === 7 * SEC)).toBe(
      true,
    );
    store.dispose();
  });

  it("imports an image into Main with complete metadata and trims it with the WASM port", async () => {
    const glue = await loadStagedWasm();
    const persistence = createMemoryPersistence(() => NOW);
    const store = new StudioEditorStore({
      openPersistence: async () => persistence,
      now: () => NOW,
      createProjectId: () => "project-image-test",
      legacyStorage: makeStorage(),
      activeProjectStorage: makeStorage(),
      kernelPortFactory: async () => new WasmTimelineKernelPort(glue),
      prepareMedia: async (params) => ({
        item: {
          id: params.itemId,
          title: "Still image",
          kind: "image",
          durationFlicks: 2 * SEC,
          fitMode: "cover",
          speedMultiplier: 1,
          assetId: "e".repeat(64),
          widthPx: 640,
          heightPx: 480,
          hasAudio: false,
          waveform: [],
          proxyStatus: "none",
        },
        thumbnailBytes: null,
      }),
    });
    await store.initialize();
    expect(store.getSnapshot().kernelKind).toBe("wasm");
    await store.importFiles([new File([new Uint8Array([1])], "still.png", { type: "image/png" })]);
    expect(store.getSnapshot().notice).toBeNull();
    const imported = timeline(store)
      .tracks.find((candidate) => candidate.kind === "main")
      ?.items.at(-1);
    expect(imported).toMatchObject({ mediaKind: "image", label: "Still image" });
    expect(imported?.sourceId ?? "").toContain("import-");
    if (imported === undefined) return;
    expect(await store.trimClipAction(imported.id, imported.startFlicks, SEC, 0)).toBe(true);
    expect(store.getSnapshot().notice).toBeNull();
    expect(clip(store, imported.id)?.durationFlicks).toBe(SEC);
    expect(await store.undoAction()).toBe(true);
    expect(clip(store, imported.id)?.durationFlicks).toBe(2 * SEC);
    const exported = await store.exportProjectJson();
    await store.createProject("Other");
    expect(
      await store.importProjectFile(
        new File([exported], "backup.muejam.json", { type: "application/json" }),
      ),
    ).toBe(true);
    expect(store.getSnapshot().notice).toMatchObject({ tone: "info" });
    expect(
      timeline(store)
        .tracks.find((candidate) => candidate.kind === "main")
        ?.items.some((candidate) => candidate.label === "Still image"),
    ).toBe(true);
    store.dispose();
  });

  it("keeps visual non-Main clips non-overlapping while audio stacks, overlaps and resizes", async () => {
    const store = await makeStore();
    expect(store.copyClipAction("clip-ovl")).toBe(true);
    expect(await store.pasteClipboardAction(2 * SEC)).toBe(true);
    const overlay = track(store, "trk-overlay")?.items ?? [];
    expect(overlay).toHaveLength(2);
    const sorted = [...overlay].sort((a, b) => a.startFlicks - b.startFlicks);
    expect(sorted[0]).toMatchObject({ id: "clip-ovl", startFlicks: SEC, durationFlicks: 3 * SEC });
    expect(sorted[1]?.startFlicks).toBe(4 * SEC);
    expect(await store.addBinItemToTimelineAction("clip-music", 0)).toBe(true);
    const audio = track(store, "trk-audio")?.items ?? [];
    expect(audio).toHaveLength(2);
    const addedAudio = audio.find(
      (item) => item.sourceId === "clip-music" && item.id !== "clip-music",
    );
    // Audio lands at the requested playhead (0) even though clip-music already spans 0-11s.
    expect(addedAudio?.startFlicks).toBe(0);
    if (addedAudio === undefined) return;
    // Slide the stacked clip over existing audio and resize both edges without collision errors.
    expect(await store.moveClipAction(addedAudio.id, "trk-audio", 2 * SEC)).toBe(true);
    expect(clip(store, addedAudio.id)?.startFlicks).toBe(2 * SEC);
    expect(await store.trimClipAction(addedAudio.id, 4 * SEC, 9 * SEC, 2 * SEC)).toBe(true);
    expect(clip(store, addedAudio.id)).toMatchObject({
      startFlicks: 4 * SEC,
      durationFlicks: 9 * SEC,
      sourceInFlicks: 2 * SEC,
    });
    expect(await store.undoAction()).toBe(true);
    expect(clip(store, addedAudio.id)).toMatchObject({
      startFlicks: 2 * SEC,
      durationFlicks: 11 * SEC,
    });
    // Overlay clips still refuse overlapping trims.
    const overlayClip = sorted[0];
    if (overlayClip === undefined) return;
    expect(await store.trimClipAction(overlayClip.id, 3 * SEC, 3 * SEC, 2 * SEC)).toBe(false);
    expect(store.getSnapshot().notice?.tone).toBe("error");
    store.dispose();
  });

  it("preserves source-in on the first left-edge trim of an unmaterialized seed clip", async () => {
    const store = await makeStore();
    const initialIntro = clip(store, "clip-intro");
    expect(initialIntro?.mediaKind).toBe("video");
    expect(await store.trimClipAction("clip-intro", SEC, 5 * SEC, SEC)).toBe(true);
    const trimmed = clip(store, "clip-intro");
    expect(trimmed).toMatchObject({
      mediaKind: "video",
      durationFlicks: 5 * SEC,
      sourceInFlicks: SEC,
    });
    expect(store.getSnapshot().notice).toBeNull();
    const trimmedAudio = await store.trimClipAction("clip-music", 0, 8 * SEC, 0);
    expect(trimmedAudio).toBe(true);
    expect(clip(store, "clip-music")?.sourceInFlicks).toBe(0);
    store.dispose();
  });

  it("reorders Main track clips with magnetic ripple_move and exact undo", async () => {
    const store = await makeStore();
    expect(await store.moveClipAction("clip-broll", "trk-main", 0)).toBe(true);
    let mainItems = track(store, "trk-main")?.items ?? [];
    expect(mainItems.map((item) => item.id)).toEqual(["clip-broll", "clip-intro"]);
    expect(mainItems[0]?.startFlicks).toBe(0);
    expect(mainItems[1]?.startFlicks).toBe(5 * SEC);
    expect(store.getLastTransaction()?.ops.map((op) => op.op)).toEqual(["move_clip"]);
    const afterFirst = JSON.stringify(timeline(store));
    expect(await store.moveClipAction("clip-broll", "trk-main", 6 * SEC)).toBe(true);
    mainItems = track(store, "trk-main")?.items ?? [];
    expect(mainItems.map((item) => item.id)).toEqual(["clip-intro", "clip-broll"]);
    expect(await store.undoAction()).toBe(true);
    expect(JSON.stringify(timeline(store))).toBe(afterFirst);
    expect(await store.undoAction()).toBe(true);
    mainItems = track(store, "trk-main")?.items ?? [];
    expect(mainItems.map((item) => item.id)).toEqual(["clip-intro", "clip-broll"]);
    expect(mainItems[0]?.startFlicks).toBe(0);
    expect(mainItems[1]?.startFlicks).toBe(6 * SEC);
    expect(await store.moveClipAction("clip-intro", "trk-overlay", 0)).toBe(true);
    expect(track(store, "trk-overlay")?.items.some((item) => item.id === "clip-intro")).toBe(true);
    expect(track(store, "trk-main")?.items.some((item) => item.kind === "gap")).toBe(true);
    expect(await store.undoAction()).toBe(true);
    expect(track(store, "trk-main")?.items.map((item) => item.id)).toEqual([
      "clip-intro",
      "clip-broll",
    ]);
    store.dispose();
  });

  it("routes Main magnetic ripple/lift edits and keeps gaps intact", async () => {
    const store = await makeStore();
    expect(await store.nudgeClipAction("clip-broll", SEC)).toBe(true);
    expect(store.getSnapshot().notice).toBeNull();
    expect(
      track(store, "trk-main")?.items.some(
        (item) => item.kind === "gap" && item.startFlicks === 6 * SEC,
      ),
    ).toBe(true);
    expect(await store.undoAction()).toBe(true);

    expect(await store.liftDeleteClipAction("clip-broll")).toBe(true);
    const mainAfterLift = track(store, "trk-main");
    expect(mainAfterLift?.items.some((item) => item.kind === "gap")).toBe(true);
    expect(store.getLastTransaction()?.ops.map((op) => op.op)).toEqual([
      "remove_clip",
      "insert_gap",
    ]);
    const gap = mainAfterLift?.items.find((item) => item.kind === "gap");
    expect(gap).toBeDefined();
    if (gap !== undefined) {
      expect(await store.liftDeleteClipAction(gap.id)).toBe(false);
      expect(store.getSnapshot().notice?.tone).toBe("error");
    }

    const before = JSON.stringify(timeline(store));
    expect(await store.rippleDeleteClipAction("clip-intro")).toBe(true);
    expect(store.getSnapshot().notice).toBeNull();
    expect(JSON.stringify(timeline(store))).not.toBe(before);
    expect(store.getLastTransaction()?.ops[0]?.op).toBe("ripple_delete");
    expect(await store.undoAction()).toBe(true);
    expect(JSON.stringify(timeline(store))).toBe(before);
    store.dispose();
  });

  it("edits clip speed/gain/caption properties and nudge with kernel transactions", async () => {
    const store = await makeStore();
    expect(await store.setClipSpeedAction("clip-music", 2)).toBe(true);
    expect(clip(store, "clip-music")?.speedMultiplier).toBe(2);
    expect(await store.setClipGainAction("clip-music", 0.25)).toBe(true);
    expect(clip(store, "clip-music")?.gainLinear).toBe(0.25);
    expect(await store.setClipCaptionTextAction("clip-cap", "Updated caption")).toBe(true);
    expect(clip(store, "clip-cap")?.captionText).toBe("Updated caption");
    expect(await store.nudgeClipAction("clip-ovl", SEC)).toBe(true);
    expect(clip(store, "clip-ovl")?.startFlicks).toBe(2 * SEC);
    expect(await store.addBinItemToTimelineAction("clip-broll")).toBe(true);
    const added = timeline(store)
      .tracks.find((item) => item.kind === "main")
      ?.items.at(-1);
    expect(added).toMatchObject({ sourceId: "clip-broll", label: "Desk B-Roll" });
    store.dispose();
  });

  it("adds/removes tracks and persists mute, lock, hidden, bookmarks and project reload", async () => {
    const store = await makeStore();
    const addedTrackId = await store.addTrackAction("overlay");
    expect(addedTrackId).not.toBeNull();
    if (addedTrackId === null) return;
    expect(await store.toggleTrackMutedAction(addedTrackId)).toBe(true);
    expect(await store.toggleTrackLockedAction(addedTrackId)).toBe(true);
    expect(await store.toggleTrackHiddenAction(addedTrackId)).toBe(true);
    const addedTrack = track(store, addedTrackId);
    expect(addedTrack).toMatchObject({ muted: true, locked: true, hidden: true });

    // Locked original overlay track rejects edits.
    expect(await store.toggleTrackLockedAction("trk-overlay")).toBe(true);
    expect(await store.moveClipAction("clip-ovl", "trk-overlay", 2 * SEC)).toBe(false);
    expect(store.getSnapshot().notice?.tone).toBe("error");
    expect(await store.toggleTrackLockedAction("trk-overlay")).toBe(true);

    expect(await store.removeTrackAction("trk-main")).toBe(false);
    expect(await store.removeTrackAction(addedTrackId)).toBe(false);
    expect(await store.toggleTrackLockedAction(addedTrackId)).toBe(true);
    expect(await store.removeTrackAction(addedTrackId)).toBe(true);
    expect(track(store, addedTrackId)).toBeUndefined();

    const bookmarkId = await store.addBookmarkAction(2 * SEC, "Intro hook");
    const secondBookmarkId = await store.addBookmarkAction(4 * SEC, "Second hook");
    expect(bookmarkId).not.toBeNull();
    expect(secondBookmarkId).not.toBeNull();
    if (bookmarkId === null || secondBookmarkId === null) return;
    expect(store.getSnapshot().project.bookmarks).toHaveLength(2);
    expect(store.getSnapshot().project.bookmarks?.map((b) => b.colorIndex)).toEqual([0, 1]);
    const serialized = await store.exportProjectJson();
    const parsed = await parseProjectImport(serialized);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.schemaVersion).toBe(3);
    expect(parsed.project.bookmarks?.[0]).toMatchObject({
      id: bookmarkId,
      label: "Intro hook",
      colorIndex: 0,
    });
    expect(await store.removeBookmarkAction(bookmarkId)).toBe(true);
    expect(store.getSnapshot().project.bookmarks).toHaveLength(1);
    expect(await store.removeBookmarkAction(secondBookmarkId)).toBe(true);
    expect(store.getSnapshot().project.bookmarks).toEqual([]);
    store.dispose();
  });
});
