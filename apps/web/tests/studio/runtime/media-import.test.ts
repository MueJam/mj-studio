import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { MemoryMediaAssetStore } from "../../../src/studio-runtime/media/asset-store";
import { prepareImportedMedia } from "../../../src/studio-runtime/media/import-media";
import type { MediaIngestPayload } from "../../../src/studio-runtime/media/media-ingest-protocol";
import { reduceWaveformLevels } from "../../../src/studio-runtime/media/waveform";

const FLICKS = 705_600_000;
const DIGEST = "b".repeat(64);

function fakeVideoIngest(): MediaIngestPayload {
  return {
    metadata: {
      video: {
        codedWidthPx: 1920,
        codedHeightPx: 1080,
        rotationDeg: 0,
        isFlippedHorizontal: false,
        pixelAspectRatio: { num: 1, den: 1 },
        masterWidthPx: 1920,
        masterHeightPx: 1080,
        durationFlicks: 3 * FLICKS,
        videoCodec: "avc1.640028",
        maxGopFrames: 30,
        isVfr: false,
        isHdr10Bit: false,
      },
      audio: {
        audioCodec: "mp4a.40.2",
        sampleRateHz: 48_000,
        channelCount: 2,
        durationFlicks: 3 * FLICKS,
      },
      containerDurationFlicks: 3 * FLICKS,
    },
    proxy: { status: "skipped", reason: "not-needed" },
    peaks: { status: "written", byteLength: 64, levelCount: 2, totalSamples: 4800 },
    peaksBytes: new Uint8Array([1, 2, 3, 4]),
    proxyBytes: new Uint8Array([9, 8]),
    waveform: [0.25, 0.5, 1],
  };
}

function makeFile(name: string, type: string, bytes: number[] = [1, 2, 3]): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe("prepareImportedMedia (T-037)", () => {
  it("ingests video through the injected T-012 boundary and persists original/proxy/peaks/thumb", async () => {
    const store = new MemoryMediaAssetStore();
    const ingest = vi.fn(async () => fakeVideoIngest());
    const result = await prepareImportedMedia({
      file: makeFile("interview.webm", "video/webm"),
      projectId: "launch-reel",
      itemId: "import-1",
      assetStore: store,
      deps: {
        digest: async () => DIGEST,
        ingest,
        thumbnail: async () => new Uint8Array([7, 7, 7]),
      },
    });
    expect(ingest).toHaveBeenCalledTimes(1);
    expect(result.item).toMatchObject({
      id: "import-1",
      title: "interview",
      kind: "video",
      durationFlicks: 3 * FLICKS,
      fitMode: "cover",
      widthPx: 1920,
      heightPx: 1080,
      hasAudio: true,
      waveform: [0.25, 0.5, 1],
      proxyStatus: "skipped",
      assetId: DIGEST,
    });
    expect(result.thumbnailBytes).toEqual(new Uint8Array([7, 7, 7]));
    expect(await store.readOriginal("launch-reel", DIGEST)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await store.readAssetFile("launch-reel", DIGEST, "peaks")).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );
    expect(await store.readAssetFile("launch-reel", DIGEST, "proxy")).toEqual(
      new Uint8Array([9, 8]),
    );
    expect(await store.readAssetFile("launch-reel", DIGEST, "thumb")).toEqual(
      new Uint8Array([7, 7, 7]),
    );
  });

  it("handles audio-only media and image thumbnails with fallback duration", async () => {
    const store = new MemoryMediaAssetStore();
    const audioPayload: MediaIngestPayload = {
      metadata: {
        video: null,
        audio: {
          audioCodec: "opus",
          sampleRateHz: 48_000,
          channelCount: 1,
          durationFlicks: 4 * FLICKS,
        },
        containerDurationFlicks: 4 * FLICKS,
      },
      proxy: { status: "skipped", reason: "not-needed" },
      peaks: { status: "written", byteLength: 32, levelCount: 1, totalSamples: 100 },
      peaksBytes: new Uint8Array([5]),
      proxyBytes: null,
      waveform: [0.5],
    };
    const audio = await prepareImportedMedia({
      file: makeFile("voice.mp3", "audio/mpeg"),
      projectId: "p1",
      itemId: "audio-1",
      assetStore: store,
      deps: {
        digest: async () => DIGEST,
        ingest: async () => audioPayload,
        thumbnail: async () => null,
      },
    });
    expect(audio.item).toMatchObject({ kind: "audio", fitMode: "native", hasAudio: true });

    const image = await prepareImportedMedia({
      file: makeFile("poster.png", "image/png", [9, 9]),
      projectId: "p1",
      itemId: "image-1",
      assetStore: store,
      deps: {
        digest: async () => "c".repeat(64),
        thumbnail: async () => new Uint8Array([4]),
        imageSize: async () => ({ widthPx: 640, heightPx: 480 }),
      },
    });
    expect(image.item).toMatchObject({
      kind: "image",
      widthPx: 640,
      heightPx: 480,
      proxyStatus: "none",
      hasAudio: false,
    });
    expect(image.item.durationFlicks).toBeGreaterThan(0);
  });

  it("rejects unsupported and empty files before reading them", async () => {
    const store = new MemoryMediaAssetStore();
    await expect(
      prepareImportedMedia({
        file: makeFile("notes.txt", "text/plain"),
        projectId: "p1",
        itemId: "bad-1",
        assetStore: store,
      }),
    ).rejects.toThrow(/Unsupported media type/);
    await expect(
      prepareImportedMedia({
        file: makeFile("empty.webm", "video/webm", []),
        projectId: "p1",
        itemId: "bad-2",
        assetStore: store,
      }),
    ).rejects.toThrow(/is empty/);
  });

  it("bounds waveform reduction to 64 points for arbitrarily long media pyramids", () => {
    const longLevel = new Float32Array(5_000);
    for (let index = 0; index < longLevel.length; index += 1) {
      longLevel[index] = Math.sin(index / 17) * 0.5 + 0.5;
    }
    longLevel[3_500] = 1.5;
    const reduced = reduceWaveformLevels([longLevel], 64);
    expect(reduced.length).toBeLessThanOrEqual(64);
    expect(reduced.length).toBeGreaterThan(0);
    expect(Math.max(...reduced)).toBe(1);
    expect(reduceWaveformLevels([], 64)).toEqual([]);

    const pyramid = [
      longLevel,
      new Float32Array(2_500).fill(0.5),
      new Float32Array(1_250).fill(0.25),
    ];
    const multi = reduceWaveformLevels(pyramid, 64);
    expect(multi.length).toBeLessThanOrEqual(64);
    expect(Math.max(...multi)).toBe(1);
  });

  it("keeps the T-012 ingest client behind a dynamic import boundary", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../../../src/studio-runtime/media/import-media.ts", import.meta.url)),
      "utf8",
    );
    expect(source).toContain('await import("./media-ingest-client")');
    expect(source).not.toMatch(/from\s+["']\.\/media-ingest-client["']/);
    expect(source).not.toMatch(/from\s+["']mediabunny["']/);
  });
});
