import { describe, expect, it } from "vitest";
import { createMemoryPersistence } from "../../../src/studio-runtime/projects/persistence";
import {
  MAX_PROJECT_IMPORT_BYTES,
  serializeProjectDocument,
} from "../../../src/studio-runtime/projects/project-migrations";
import { createSeedProject } from "../../../src/studio-runtime/projects/project-model";
import type { StudioMediaBinItem } from "../../../src/studio-runtime/stage/types";
import { StudioEditorStore } from "../../../src/studio-runtime/store/editor-store";

const NOW = 1_800_000_000_000;
const FLICKS = 705_600_000;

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

function makeStore(
  persistence = createMemoryPersistence(() => NOW),
  legacyStorage = makeStorage(),
  activeProjectStorage = makeStorage(),
) {
  return new StudioEditorStore({
    openPersistence: async () => persistence,
    now: () => NOW,
    createProjectId: () => `project-test-${Math.random().toString(36).slice(2, 6)}`,
    prepareMedia: async (params) => {
      const item: StudioMediaBinItem = {
        id: params.itemId,
        title: "Imported clip",
        kind: "video",
        durationFlicks: 2 * FLICKS,
        fitMode: "cover",
        speedMultiplier: 1,
        assetId: "d".repeat(64),
        waveform: [0.4, 0.7],
        proxyStatus: "skipped",
      };
      return { item, thumbnailBytes: null };
    },
    legacyStorage,
    activeProjectStorage,
  });
}

describe("StudioEditorStore (T-037)", () => {
  it("seeds, creates, renames, exports, imports, switches and deletes projects", async () => {
    const persistence = createMemoryPersistence(() => NOW);
    const store = makeStore(persistence);
    await store.initialize();
    expect(store.getSnapshot().project.title).toBe("Launch reel");
    expect(await persistence.repository.list()).toHaveLength(1);

    const createdId = await store.createProject("Client cut");
    expect(store.getSnapshot().project).toMatchObject({ id: createdId, title: "Client cut" });
    await store.renameCurrentProject("  Renamed client cut  ");
    expect(store.getSnapshot().project.title).toBe("Renamed client cut");
    await store.initialize();

    const exported = await store.exportProjectJson();
    const withExtra = JSON.parse(exported) as Record<string, unknown>;
    expect(withExtra.title).toBe("Renamed client cut");
    expect(await store.importProjectJson(JSON.stringify({ ...withExtra, schemaVersion: 9 }))).toBe(
      false,
    );
    expect(store.getSnapshot().notice?.tone).toBe("error");
    expect(await store.importProjectJson(exported)).toBe(true);
    expect(store.getSnapshot().project.title).toBe("Renamed client cut");

    await store.switchProject("launch-reel");
    expect(store.getSnapshot().project.title).toBe("Launch reel");
    expect(store.getSnapshot().projects.length).toBeGreaterThanOrEqual(3);
    expect(await store.deleteCurrentProject()).toBe(true);
    expect(store.getSnapshot().project.title).not.toBe("Launch reel");
    store.dispose();
  });

  it("imports media into the bin and timeline, persists it, and restores on reload", async () => {
    const persistence = createMemoryPersistence(() => NOW);
    const activeStorage = makeStorage();
    const storeA = makeStore(persistence, makeStorage(), activeStorage);
    await storeA.initialize();
    const initialClips = storeA
      .getSnapshot()
      .project.timeline.tracks.reduce((count, track) => count + track.items.length, 0);
    await storeA.importFiles([
      new File([new Uint8Array([1])], "clip.webm", { type: "video/webm" }),
    ]);
    const snapshotA = storeA.getSnapshot();
    expect(snapshotA.imports[0]).toMatchObject({ fileName: "clip.webm", state: "done" });
    expect(snapshotA.project.binItems).toHaveLength(4);
    expect(snapshotA.saveState).toBe("saved");
    const clipsAfter = snapshotA.project.timeline.tracks.reduce(
      (count, track) => count + track.items.length,
      0,
    );
    expect(clipsAfter).toBe(initialClips + 1);
    storeA.dispose();

    const storeB = makeStore(persistence, makeStorage(), activeStorage);
    await storeB.initialize();
    expect(storeB.getSnapshot().project.binItems.map((item) => item.title)).toContain(
      "Imported clip",
    );
    const importedItem = storeB
      .getSnapshot()
      .project.binItems.find((item) => item.title === "Imported clip");
    const mainTrack = storeB.getSnapshot().project.timeline.tracks.find((t) => t.kind === "main");
    expect(importedItem).toBeDefined();
    expect(mainTrack?.items.some((item) => item.sourceId === importedItem?.id)).toBe(true);
    storeB.dispose();
  });

  it("adds a bin item to the timeline and removes it with its media", async () => {
    const store = makeStore();
    await store.initialize();
    await store.importFiles([new File([new Uint8Array([1])], "clip.webm", { type: "video/webm" })]);
    const item = store.getSnapshot().project.binItems.at(-1);
    expect(item).toBeDefined();
    if (item === undefined) return;
    const before = store
      .getSnapshot()
      .project.timeline.tracks.reduce((count, track) => count + track.items.length, 0);
    await store.addBinItemToTimelineAction(item.id, 1 * FLICKS);
    const after = store
      .getSnapshot()
      .project.timeline.tracks.reduce((count, track) => count + track.items.length, 0);
    expect(after).toBe(before + 1);
    await store.removeBinItem(item.id);
    expect(store.getSnapshot().project.binItems.some((b) => b.id === item.id)).toBe(false);
    expect(
      store
        .getSnapshot()
        .project.timeline.tracks.some((track) => track.items.some((c) => c.sourceId === item.id)),
    ).toBe(false);
    store.dispose();
  });

  it("migrates a legacy localStorage project when OPFS is empty", async () => {
    const persistence = createMemoryPersistence(() => NOW);
    const legacyStorage = makeStorage();
    const seed = createSeedProject(NOW);
    legacyStorage.setItem(
      "muejam:studio-project-v1",
      JSON.stringify({ title: "Legacy reel", model: seed.timeline, binItems: seed.binItems }),
    );
    const store = makeStore(persistence, legacyStorage);
    await store.initialize();
    expect(store.getSnapshot().project.title).toBe("Legacy reel");
    expect(legacyStorage.getItem("muejam:studio-project-v1")).toBeNull();
    expect(await persistence.repository.list()).toHaveLength(1);
    store.dispose();
  });

  it("handles unbound filter/sort methods and edits issued before initialization", async () => {
    const persistence = createMemoryPersistence(() => NOW);
    const store = new StudioEditorStore({
      openPersistence: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return persistence;
      },
      now: () => NOW,
      createProjectId: () => "project-late",
      legacyStorage: makeStorage(),
      activeProjectStorage: makeStorage(),
    });
    const { setFilterText, setSortKey } = store;
    setFilterText("bloom");
    setSortKey("duration");
    expect(store.getSnapshot().filterText).toBe("bloom");
    expect(store.getSnapshot().sortKey).toBe("duration");
    const pending = store.renameCurrentProject("Early rename");
    await pending;
    expect(store.getSnapshot().project.title).toBe("Early rename");
    expect(await persistence.repository.load("launch-reel")).toMatchObject({
      title: "Early rename",
    });
    store.dispose();
  });

  it("does not drop a queued save on dispose", async () => {
    const persistence = createMemoryPersistence(() => NOW);
    const store = makeStore(persistence);
    await store.initialize();
    const pending = store.renameCurrentProject("Survives dispose");
    store.dispose();
    await pending;
    expect(await persistence.repository.load("launch-reel")).toMatchObject({
      title: "Survives dispose",
    });
  });

  it("keeps an in-flight import attached to its original project after switching", async () => {
    const persistence = createMemoryPersistence(() => NOW);
    const releaseRef: { current: (() => void) | null } = { current: null };
    const gate = new Promise<void>((resolve) => {
      releaseRef.current = resolve;
    });
    const store = new StudioEditorStore({
      openPersistence: async () => persistence,
      now: () => NOW,
      createProjectId: () => "project-other",
      legacyStorage: makeStorage(),
      activeProjectStorage: makeStorage(),
      prepareMedia: async (params) => {
        await gate;
        const item: StudioMediaBinItem = {
          id: params.itemId,
          title: "Deferred clip",
          kind: "video",
          durationFlicks: FLICKS,
          fitMode: "cover",
          speedMultiplier: 1,
          assetId: "e".repeat(64),
        };
        return { item, thumbnailBytes: null };
      },
    });
    await store.initialize();
    await store.createProject("Other project");
    await store.switchProject("launch-reel");
    const importPromise = store.importFiles([
      new File([new Uint8Array([1])], "deferred.webm", { type: "video/webm" }),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await store.switchProject("project-other");
    releaseRef.current?.();
    await importPromise;
    expect(store.getSnapshot().project.id).toBe("project-other");
    expect(store.getSnapshot().project.binItems).toHaveLength(0);
    const original = await persistence.repository.load("launch-reel");
    expect(original?.binItems.some((item) => item.title === "Deferred clip")).toBe(true);
    expect(store.getSnapshot().imports[0]).toMatchObject({
      state: "done",
      projectId: "launch-reel",
    });
    store.dispose();
  });

  it("rejects oversized project files without reading them", async () => {
    const store = makeStore();
    await store.initialize();
    const oversized = new File(["x".repeat(MAX_PROJECT_IMPORT_BYTES + 1)], "big.json", {
      type: "application/json",
    });
    expect(await store.importProjectFile(oversized)).toBe(false);
    expect(store.getSnapshot().notice?.message).toContain("too large");
    store.dispose();
  });

  it("refuses to delete the last remaining project", async () => {
    const store = makeStore();
    await store.initialize();
    expect(await store.deleteCurrentProject()).toBe(false);
    expect(store.getSnapshot().notice?.message).toContain("Keep at least one project");
    store.dispose();
  });

  it("rejects deeply invalid imported JSON without mutating the active project", async () => {
    const store = makeStore();
    await store.initialize();
    const before = await serializeProjectDocument(store.getSnapshot().project);
    expect(await store.importProjectJson(JSON.stringify({ schemaVersion: 1, id: "x" }))).toBe(
      false,
    );
    expect(store.getSnapshot().notice?.tone).toBe("error");
    expect(await serializeProjectDocument(store.getSnapshot().project)).toBe(before);
    store.dispose();
  });
});
