import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  decodeLegacyBlocksJson,
  encodeLegacyBlocksJson,
  fetchCloudProject,
  saveCloudProjectBlocks,
} from "../../src/modules/studio/runtime-bridge/cloud-project-adapter";

const LEGACY_BLOCKS = {
  version: 2,
  revision: 4,
  width: 1080,
  height: 1920,
  fps: 30,
  customProjectMeta: { templateId: "cairo-v1" },
  layers: [
    {
      id: "layer-v1",
      type: "visual",
      order: 0,
      name: "Main Video",
      clips: [
        {
          id: "clip-vid-1",
          name: "Intro",
          type: "video",
          start: 0,
          duration: 5.5,
          url: "https://s3.eu-south-1.wasabisys.com/bucket/studio-uploads/proj-1/intro.mp4",
          mediaStartOffset: 1.25,
          playbackRate: 1.5,
          opacity: 0.9,
          fit: "cover",
          transform: { x: 10, y: -5, scale: 1.2, rotation: 90, fit: "cover" },
          animation: { in: { type: "fade", duration: 0.4 } },
          transitionOut: { type: "crossfade", duration: 0.3 },
          localMediaId: "loc-1",
          storageMode: "local",
          uploadStatus: "local",
        },
      ],
    },
    {
      id: "layer-a1",
      type: "audio",
      order: 1,
      name: "Voiceover",
      isMuted: true,
      clips: [
        {
          id: "clip-vo-1",
          type: "voice",
          start: 0.5,
          duration: 4,
          audioUrl: "blob:https://studio.muejam.com/abc",
          volume: 0.8,
          isMuted: false,
        },
      ],
    },
    {
      id: "layer-t1",
      type: "text",
      order: 2,
      name: "Captions",
      clips: [
        {
          id: "clip-txt-1",
          type: "subtitle",
          start: 1,
          duration: 2.5,
          content: "أهلاً بكم في استوديو معجم",
          textStyle: { fontFamily: "Alexandria", fontSize: 56, color: "#f6f0e6" },
          metadata: { ownership: "user" },
        },
      ],
    },
  ],
};

describe("legacy blocks_json bidirectional adapter", () => {
  it("decodes video, voice, and subtitle layers into exact Flicks with local-first refs", () => {
    const decoded = decodeLegacyBlocksJson(LEGACY_BLOCKS, {
      id: "33333333-3333-4333-8333-333333333333",
      title: "Cairo Reel",
      timestampMs: 1_700_000_000_000,
    });

    expect(decoded.revision).toBe(4);
    expect(decoded.doc.timeline.widthPx).toBe(1080);
    expect(decoded.doc.timeline.heightPx).toBe(1920);
    expect(decoded.doc.timeline.tracks).toHaveLength(3);

    const videoTrack = decoded.doc.timeline.tracks[0];
    const videoClip = videoTrack?.items[0];
    expect(videoClip?.mediaKind).toBe("video");
    expect(videoClip?.durationFlicks).toBe(Math.round(5.5 * FLICKS_PER_SECOND));
    expect(videoClip?.sourceInFlicks).toBe(Math.round(1.25 * FLICKS_PER_SECOND));
    expect(videoClip?.speedMultiplier).toBe(1.5);
    expect(videoClip?.transform?.fitMode).toBe("cover");
    expect(videoClip?.transform?.rotationRad).toBeCloseTo(Math.PI / 2, 4);

    expect(decoded.clipMediaRefs["clip-vid-1"]?.storageMode).toBe("local");
    expect(decoded.clipMediaRefs["clip-vid-1"]?.localMediaId).toBe("loc-1");
    expect(decoded.clipMediaRefs["clip-vo-1"]?.storageMode).toBe("local");

    const audioClip = decoded.doc.timeline.tracks[1]?.items[0];
    expect(audioClip?.audioRole).toBe("voice");
    expect(audioClip?.gainLinear).toBe(0.8);

    const txtClip = decoded.doc.timeline.tracks[2]?.items[0];
    expect(txtClip?.mediaKind).toBe("caption");
    expect(txtClip?.captionText).toBe("أهلاً بكم في استوديو معجم");
    expect(txtClip?.captionFontFamily).toBe("Alexandria");
    expect(txtClip?.captionFontSizePx).toBe(56);
  });

  it("round-trips back to legacy blocks_json without dropping animation/transition/metadata", () => {
    const decoded = decodeLegacyBlocksJson(LEGACY_BLOCKS, {
      id: "33333333-3333-4333-8333-333333333333",
      title: "Cairo Reel",
      timestampMs: 1_700_000_000_000,
    });
    const encoded = encodeLegacyBlocksJson(
      decoded.doc,
      decoded.rawBlocksJson,
      decoded.clipMediaRefs,
    );

    expect(encoded.customProjectMeta).toEqual({ templateId: "cairo-v1" });
    const layers = encoded.layers as Array<{ clips: Array<Record<string, unknown>> }>;
    const vClip = layers[0]?.clips[0];
    expect(vClip?.animation).toEqual({ in: { type: "fade", duration: 0.4 } });
    expect(vClip?.transitionOut).toEqual({ type: "crossfade", duration: 0.3 });
    expect(vClip?.localMediaId).toBe("loc-1");
    expect(vClip?.storageMode).toBe("local");

    const tClip = layers[2]?.clips[0];
    expect(tClip?.metadata).toEqual({ ownership: "user" });
    expect(tClip?.content).toBe("أهلاً بكم في استوديو معجم");
  });

  it("fetches cloud project and saves via CAS handling 200 and 409 conflicts", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return Response.json({
          project: {
            id: "33333333-3333-4333-8333-333333333333",
            name: "Cairo Reel",
            crated_at: "2026-12-01T10:00:00Z",
            blocks_json: LEGACY_BLOCKS,
          },
        });
      }
      const sent = JSON.parse(String(init?.body ?? "{}")) as { expectedRevision: number };
      if (sent.expectedRevision === 4) {
        return Response.json({ ok: true, revision: 5, blocksJson: { version: 2, revision: 5 } });
      }
      return Response.json(
        {
          error: { code: "TIMELINE_REVISION_CONFLICT" },
          serverRevision: 7,
          serverBlocksJson: { version: 2, revision: 7 },
        },
        { status: 409 },
      );
    });

    const loaded = await fetchCloudProject("33333333-3333-4333-8333-333333333333", {
      fetchImpl: fetchMock as typeof fetch,
    });
    expect(loaded.kind).toBe("ok");
    if (loaded.kind !== "ok") return;

    const saved = await saveCloudProjectBlocks(loaded.doc.id, loaded.doc, {
      expectedRevision: loaded.revision,
      prevBlocksJson: loaded.rawBlocksJson,
      clipMediaRefs: loaded.clipMediaRefs,
      fetchImpl: fetchMock as typeof fetch,
    });
    expect(saved.kind).toBe("ok");
    if (saved.kind === "ok") expect(saved.revision).toBe(5);

    const conflict = await saveCloudProjectBlocks(loaded.doc.id, loaded.doc, {
      expectedRevision: 2,
      prevBlocksJson: loaded.rawBlocksJson,
      clipMediaRefs: loaded.clipMediaRefs,
      fetchImpl: fetchMock as typeof fetch,
    });
    expect(conflict.kind).toBe("conflict");
    if (conflict.kind === "conflict") expect(conflict.serverRevision).toBe(7);
  });
});
