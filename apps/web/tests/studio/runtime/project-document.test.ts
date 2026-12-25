import { MAX_FLICKS_INT53 } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  MAX_PROJECT_IMPORT_BYTES,
  parseProjectImport,
  parseStoredProject,
  serializeProjectDocument,
  stripRuntimeFields,
} from "../../../src/studio-runtime/projects/project-migrations";
import {
  addBinItemToTimeline,
  addImportedMediaToProject,
  createEmptyProject,
  createSeedProject,
  removeBinItemFromProject,
  summarizeProject,
} from "../../../src/studio-runtime/projects/project-model";
import type { StudioMediaBinItem } from "../../../src/studio-runtime/stage/types";

const NOW = 1_800_000_000_000;

const importedItem: StudioMediaBinItem = {
  id: "import-test-1",
  title: "Test clip",
  kind: "video",
  durationFlicks: 2 * 705_600_000,
  fitMode: "cover",
  speedMultiplier: 1,
  assetId: "a".repeat(64),
  fileName: "test.webm",
  mimeType: "video/webm",
  widthPx: 1280,
  heightPx: 720,
  hasAudio: true,
  waveform: [0.2, 0.8, 0.4],
  proxyStatus: "skipped",
};

describe("project document schema and migration", () => {
  it("round-trips the seed project and strips runtime thumbnail/source URLs", async () => {
    const seed = createSeedProject(NOW);
    const runtimeDoc = {
      ...seed,
      binItems: seed.binItems.map((item) => ({
        ...item,
        thumbnailUrl: "blob:runtime-thumb",
        sourceUrl: "blob:runtime-source",
      })),
    };
    const json = await serializeProjectDocument(runtimeDoc);
    expect(json).not.toContain("blob:");
    const parsed = await parseProjectImport(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.title).toBe("Launch reel");
    expect(parsed.project.timeline.tracks).toHaveLength(seed.timeline.tracks.length);
    expect(parsed.project.binItems).toHaveLength(3);
    expect(stripRuntimeFields(runtimeDoc).binItems[0]?.thumbnailUrl).toBeUndefined();
  });

  it("rejects oversized, malformed, wrong-version, unknown-key and unsafe Flicks payloads", async () => {
    const seed = createSeedProject(NOW);
    const base = JSON.parse(await serializeProjectDocument(seed)) as Record<string, unknown>;

    const oversized = await parseProjectImport(
      JSON.stringify({ ...base, title: "x".repeat(MAX_PROJECT_IMPORT_BYTES + 1) }),
    );
    expect(oversized).toMatchObject({ ok: false, code: "too_large" });

    expect(await parseProjectImport("{")).toMatchObject({ ok: false, code: "invalid_json" });
    expect(await parseProjectImport(JSON.stringify({ ...base, schemaVersion: 99 }))).toMatchObject({
      ok: false,
      code: "unsupported_version",
    });
    expect(await parseProjectImport(JSON.stringify({ ...base, extra: true }))).toMatchObject({
      ok: false,
      code: "invalid_schema",
    });
    expect(
      await parseProjectImport(
        JSON.stringify({
          ...base,
          timeline: { ...(base.timeline as object), durationFlicks: MAX_FLICKS_INT53 + 1 },
        }),
      ),
    ).toMatchObject({ ok: false, code: "invalid_schema" });
    expect(
      await parseProjectImport(
        JSON.stringify({
          ...base,
          timeline: { ...(base.timeline as object), durationFlicks: 12.5 },
        }),
      ),
    ).toMatchObject({ ok: false, code: "invalid_schema" });

    const duplicateBin = {
      ...base,
      binItems: [
        ...(base.binItems as unknown[]),
        (base.binItems as Array<Record<string, unknown>>)[0],
      ],
    };
    expect(await parseProjectImport(JSON.stringify(duplicateBin))).toMatchObject({
      ok: false,
      code: "invalid_schema",
    });
  });

  it("migrates v1 documents and v1 track state fields to schema v2", async () => {
    const seed = createSeedProject(NOW);
    const v1 = {
      ...JSON.parse(await serializeProjectDocument(seed)),
      schemaVersion: 1,
      bookmarks: undefined,
    } as Record<string, unknown>;
    const parsed = await parseProjectImport(JSON.stringify(v1));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.schemaVersion).toBe(3);
    expect(parsed.project.bookmarks).toEqual([]);
    expect(parsed.project.timeline.tracks.length).toBe(seed.timeline.tracks.length);

    const withHidden = JSON.parse(await serializeProjectDocument(seed)) as Record<string, unknown>;
    const timeline = withHidden.timeline as { tracks: Array<Record<string, unknown>> };
    timeline.tracks[0] = { ...timeline.tracks[0], hidden: true, muted: true, locked: true };
    const hiddenParsed = await parseProjectImport(JSON.stringify(withHidden));
    expect(hiddenParsed.ok).toBe(true);
    if (!hiddenParsed.ok) return;
    expect(hiddenParsed.project.timeline.tracks[0]).toMatchObject({
      hidden: true,
      muted: true,
      locked: true,
    });
  });

  it("migrates the unversioned legacy project shape", async () => {
    const seed = createSeedProject(NOW);
    const legacy = {
      title: "Old reel",
      model: seed.timeline,
      binItems: seed.binItems,
    };
    const migrated = await parseStoredProject(JSON.stringify(legacy), "launch-reel", NOW);
    expect(migrated).not.toBeNull();
    expect(migrated?.schemaVersion).toBe(3);
    expect(migrated?.bookmarks).toEqual([]);
    expect(migrated?.title).toBe("Old reel");
    expect(migrated?.binItems).toHaveLength(3);
    expect(await parseStoredProject("not json", "launch-reel", NOW)).toBeNull();
  });
});

describe("project document mutations", () => {
  it("adds imported media to the correct track and removes linked clips with the media", () => {
    const seed = createSeedProject(NOW);
    const withVideo = addImportedMediaToProject(seed, importedItem, NOW + 1);
    expect(withVideo.binItems.some((item) => item.id === importedItem.id)).toBe(true);
    const mainTrack = withVideo.timeline.tracks.find((track) => track.kind === "main");
    const clip = mainTrack?.items.find((item) => item.sourceId === importedItem.id);
    expect(clip).toMatchObject({
      label: "Test clip",
      durationFlicks: importedItem.durationFlicks,
      peaks: importedItem.waveform,
    });
    expect(summarizeProject(withVideo)).toMatchObject({ mediaCount: 4 });

    const audioItem: StudioMediaBinItem = {
      ...importedItem,
      id: "import-audio-1",
      title: "Voice bed",
      kind: "audio",
      fitMode: "native",
    };
    const withAudio = addImportedMediaToProject(withVideo, audioItem, NOW + 2);
    const audioTrack = withAudio.timeline.tracks.find((track) => track.kind === "audio");
    const addedAudio = audioTrack?.items.find((item) => item.sourceId === audioItem.id);
    expect(addedAudio).toBeDefined();
    // Imported audio stacks at the playhead (0) and overlaps the existing ambient bed.
    expect(addedAudio?.startFlicks).toBe(0);
    expect(audioTrack?.items.some((item) => item.id === "clip-music")).toBe(true);

    const removed = removeBinItemFromProject(withAudio, audioItem.id);
    expect(removed.binItems.some((item) => item.id === audioItem.id)).toBe(false);
    const removedAudioTrack = removed.timeline.tracks.find((track) => track.kind === "audio");
    expect(removedAudioTrack?.items.some((item) => item.sourceId === audioItem.id)).toBe(false);

    // Removing an imported Main clip repacks the remaining Main items contiguously from 0.
    const removedVideo = removeBinItemFromProject(withVideo, importedItem.id);
    const mainAfterRemove = removedVideo.timeline.tracks.find((track) => track.kind === "main");
    let cursor = 0;
    for (const item of mainAfterRemove?.items ?? []) {
      expect(item.startFlicks).toBe(cursor);
      cursor += item.durationFlicks;
    }
    expect(mainAfterRemove?.items.some((item) => item.sourceId === importedItem.id)).toBe(false);
  });

  it("places a bin item on the timeline at a frame-quantized drop position", () => {
    const seed = createSeedProject(NOW);
    const withItem = addImportedMediaToProject(seed, importedItem, NOW);
    const dropped = addBinItemToTimeline(withItem, importedItem.id, 1_000_000_123, NOW + 5);
    const mainTrack = dropped.timeline.tracks.find((track) => track.kind === "main");
    const clips = mainTrack?.items.filter((item) => item.sourceId === importedItem.id) ?? [];
    expect(clips).toHaveLength(2);
    const frameFlicks = Math.round(705_600_000 / 30);
    expect(clips[1]?.startFlicks).toBe(Math.round(1_000_000_123 / frameFlicks) * frameFlicks);
  });

  it("creates empty projects with all four standard tracks", () => {
    const empty = createEmptyProject("project-test", "  Client cut  ", NOW, 24, 1);
    expect(empty.title).toBe("Client cut");
    expect(empty.timeline.tracks.map((track) => track.kind)).toEqual([
      "overlay",
      "main",
      "audio",
      "caption",
    ]);
    expect(empty.timeline.durationFlicks).toBe(0);
  });
});
