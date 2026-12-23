import { describe, expect, it } from "vitest";
import {
  exportTimeline,
  frameIndexToTimestampUs,
  resolveVideoEncodeConfig,
  sampleOffsetToTimestampUs,
  selectAvcCodecString,
} from "../../src/export";
import {
  AUDIO_ENCODE_QUEUE_LIMIT,
  ExportError,
  type IExportBlobStore,
  VIDEO_ENCODE_QUEUE_LIMIT,
} from "../../src/export/types";
import {
  createMockBlobStore,
  createMockExportBackend,
  createMockFrameRenderer,
  createMockRecorder,
  createSineAudioSource,
} from "./helpers/mock-export-ports";

/** Compile-time structural parity check against `@muejam/storage` `IBlobStore` without importing it. */
interface StorageIBlobStoreShape {
  openExportStream(
    exportId: string,
    ext: "mp4" | "webm",
  ): Promise<{
    readonly writable: WritableStream<{
      readonly type: "write";
      readonly data: Uint8Array;
      readonly position: number;
    }>;
    commit(): Promise<void>;
    abort(): Promise<void>;
  }>;
}

describe("Hardware export pipeline, backpressure, dynamic AVC levels, and teardown", () => {
  it("keeps structural assignability with @muejam/storage IBlobStore and selects dynamic AVC levels", async () => {
    const rec = createMockRecorder();
    const storageLike: StorageIBlobStoreShape = createMockBlobStore(rec);
    const exportPort: IExportBlobStore = storageLike;
    expect(typeof exportPort.openExportStream).toBe("function");

    expect(selectAvcCodecString(1920, 1080, 30, "64")).toBe("avc1.640028");
    expect(selectAvcCodecString(1920, 1080, 60, "64")).toBe("avc1.64002a");
    expect(selectAvcCodecString(3840, 2160, 30, "64")).toBe("avc1.640033");

    const fallbackCfg = await resolveVideoEncodeConfig({
      pipeline: "webcodecs-mp4",
      widthPx: 1920,
      heightPx: 1080,
      fps: 60,
      videoBitrateBps: 12_000_000,
      isConfigSupported: async (cfg) => ({ supported: cfg.codec.startsWith("avc1.4d") }),
    });
    expect(fallbackCfg.codec).toBe("avc1.4d002a");
    expect(fallbackCfg.avc?.format).toBe("avc");
  });

  it("rejects cloud-render-p1 and invalid odd dimensions before opening any OPFS stream", async () => {
    const rec = createMockRecorder();
    await expect(
      exportTimeline({
        exportId: "exp_cloud",
        exportPipeline: "cloud-render-p1",
        widthPx: 1920,
        heightPx: 1080,
        fps: 30,
        durationSec: 1,
        blobStore: createMockBlobStore(rec),
        frameRenderer: createMockFrameRenderer(rec),
      }),
    ).rejects.toMatchObject({ code: "EXPORT_PIPELINE_UNAVAILABLE" });

    await expect(
      exportTimeline({
        exportId: "exp_odd",
        exportPipeline: "webcodecs-mp4",
        widthPx: 1919,
        heightPx: 1080,
        fps: 30,
        durationSec: 1,
        blobStore: createMockBlobStore(rec),
        frameRenderer: createMockFrameRenderer(rec),
      }),
    ).rejects.toMatchObject({ code: "INVALID_EXPORT_CONFIG" });
    expect(rec.committedExports).toHaveLength(0);
  });

  it("enforces Video<=6 & Audio<=8 backpressure, 100ms interleaved f32-planar audio, 2-pass mastering, and zero leaked handles", async () => {
    const rec = createMockRecorder();
    const res = await exportTimeline({
      exportId: "exp_mp4",
      exportPipeline: "webcodecs-mp4",
      widthPx: 1920,
      heightPx: 1080,
      fps: 30,
      durationSec: 2,
      blobStore: createMockBlobStore(rec),
      frameRenderer: createMockFrameRenderer(rec),
      audioSource: createSineAudioSource(2, 48_000, -20, 48_000),
      backend: createMockExportBackend(rec),
      readExportBlob: async () => new Blob([new Uint8Array(1024)]),
      postMuxValidator: {
        async validate({ expected }) {
          return {
            valid: true,
            byteLength: 1024,
            durationSec: expected.durationSec,
            lumaVariances: [0.05],
          };
        },
      },
    });

    expect(res.containerExt).toBe("mp4");
    expect(res.videoFrameCount).toBe(60);
    expect(res.audioFrameCount).toBe(96_000);
    // 2s (48k chunks) yields 19x4800 + 4728 + 72-frame lookahead flush = 21 slices totaling exactly 96,000 frames.
    expect(rec.audioDataOpened).toBe(21);
    expect(rec.audioDataClosed).toBe(rec.audioDataOpened);
    expect(rec.videoFramesClosed).toBe(rec.videoFramesOpened);
    expect(rec.maxVideoQueueBeforeSubmit).toBeLessThanOrEqual(VIDEO_ENCODE_QUEUE_LIMIT);
    expect(rec.maxAudioQueueBeforeSubmit).toBeLessThanOrEqual(AUDIO_ENCODE_QUEUE_LIMIT);
    expect(rec.listenerCounts).toEqual({ video: 0, audio: 0 });
    expect(res.mastering?.outputLufs ?? 0).toBeGreaterThanOrEqual(-14.5);
    expect(res.mastering?.outputLufs ?? 0).toBeLessThanOrEqual(-13.5);
    expect(res.mastering?.outputTruePeakDbtp ?? 0).toBeLessThanOrEqual(-1.0);
    expect(rec.lifecycle.indexOf("output.finalize")).toBeLessThan(
      rec.lifecycle.indexOf("stream.commit"),
    );
  });

  it("wakes blocked backpressure immediately on fatal encoder error and runs deterministic teardown on mux failure", async () => {
    const recEnc = createMockRecorder();
    await expect(
      exportTimeline({
        exportId: "exp_enc_err",
        exportPipeline: "webcodecs-mp4",
        widthPx: 1920,
        heightPx: 1080,
        fps: 30,
        durationSec: 1,
        blobStore: createMockBlobStore(recEnc),
        frameRenderer: createMockFrameRenderer(recEnc),
        backend: createMockExportBackend(recEnc, { failVideoOnSubmit: 7 }),
      }),
    ).rejects.toThrow(/fatal video encoder error/i);
    expect(recEnc.lifecycle.slice(-3)).toEqual([
      "output.cancel",
      "videoEncoder.close",
      "stream.abort",
    ]);
    expect(recEnc.videoFramesClosed).toBe(recEnc.videoFramesOpened);
    expect(recEnc.listenerCounts).toEqual({ video: 0, audio: 0 });

    const recMux = createMockRecorder();
    await expect(
      exportTimeline({
        exportId: "exp_mux_err",
        exportPipeline: "webcodecs-webm",
        widthPx: 1920,
        heightPx: 1080,
        fps: 30,
        durationSec: 1,
        blobStore: createMockBlobStore(recMux),
        frameRenderer: createMockFrameRenderer(recMux),
        audioSource: createSineAudioSource(1, 48_000, -18),
        backend: createMockExportBackend(recMux, { failMuxOnPacket: 3 }),
      }),
    ).rejects.toThrow(/mux/i);
    expect(recMux.lifecycle.slice(-4)).toEqual([
      "output.cancel",
      "videoEncoder.close",
      "audioEncoder.close",
      "stream.abort",
    ]);
    expect(recMux.videoFramesClosed).toBe(recMux.videoFramesOpened);
    expect(recMux.audioDataClosed).toBe(recMux.audioDataOpened);
  });

  it("isolates post-commit validation errors (no cancel on finalized output) and invokes deleteExport", async () => {
    const rec = createMockRecorder();
    await expect(
      exportTimeline({
        exportId: "exp_blank",
        exportPipeline: "webcodecs-mp4",
        widthPx: 1920,
        heightPx: 1080,
        fps: 30,
        durationSec: 0.5,
        blobStore: createMockBlobStore(rec),
        frameRenderer: createMockFrameRenderer(rec),
        backend: createMockExportBackend(rec),
        readExportBlob: async () => new Blob([new Uint8Array(64)]),
        deleteExport: async (id, ext) => {
          rec.deletedExports.push(`${id}.${ext}`);
        },
        postMuxValidator: {
          async validate() {
            throw new ExportError("BLANK_EXPORT_LUMA", "blank export");
          },
        },
      }),
    ).rejects.toMatchObject({ code: "BLANK_EXPORT_LUMA" });
    expect(rec.lifecycle).not.toContain("output.cancel");
    expect(rec.lifecycle).not.toContain("stream.abort");
    expect(rec.deletedExports).toEqual(["exp_blank.mp4"]);
  });

  it("computes drift-free index-multiplied timestamps at 29.97 fps and orchestrates 900 frames (30s 1080p30) well under 5.0 s", async () => {
    const fps2997 = 30_000 / 1_001;
    expect(frameIndexToTimestampUs(900, fps2997)).toBe(30_030_000);
    expect(sampleOffsetToTimestampUs(48_000, 48_000)).toBe(1_000_000);

    const rec = createMockRecorder();
    const res = await exportTimeline({
      exportId: "exp_900",
      exportPipeline: "webcodecs-mp4",
      widthPx: 1920,
      heightPx: 1080,
      fps: 30,
      durationSec: 30,
      blobStore: createMockBlobStore(rec),
      frameRenderer: createMockFrameRenderer(rec),
      audioSource: createSineAudioSource(30, 48_000, -18, 96_000),
      backend: createMockExportBackend(rec),
    });
    expect(res.videoFrameCount).toBe(900);
    expect(res.audioFrameCount).toBe(1_440_000);
    expect(res.elapsedMs).toBeLessThanOrEqual(5_000);
    expect(rec.maxVideoQueueBeforeSubmit).toBeLessThanOrEqual(VIDEO_ENCODE_QUEUE_LIMIT);
    expect(rec.maxAudioQueueBeforeSubmit).toBeLessThanOrEqual(AUDIO_ENCODE_QUEUE_LIMIT);
    expect(rec.videoFramesClosed).toBe(900);
    // 30s (96k chunks) yields 300 body slices + 1 final 72-frame lookahead flush slice = 301 slices.
    expect(rec.audioDataClosed).toBe(301);
  });

  it("closes audioSource.openPass() async generator finally block when mux fails mid-export", async () => {
    const rec = createMockRecorder();
    let pass2FinallyCalled = false;
    let passCount = 0;
    const trackedAudio = {
      sampleRateHz: 48_000,
      async *openPass() {
        passCount += 1;
        const isPass2 = passCount === 2;
        try {
          for (let i = 0; i < 10; i += 1) {
            const left = new Float32Array(4_800).fill(0.1);
            const right = new Float32Array(4_800).fill(0.1);
            yield { left, right, frameCount: 4_800, startFrame: i * 4_800, sampleRateHz: 48_000 };
          }
        } finally {
          if (isPass2) pass2FinallyCalled = true;
        }
      },
    };
    await expect(
      exportTimeline({
        exportId: "exp_gen_close",
        exportPipeline: "webcodecs-mp4",
        widthPx: 1920,
        heightPx: 1080,
        fps: 30,
        durationSec: 1,
        blobStore: createMockBlobStore(rec),
        frameRenderer: createMockFrameRenderer(rec),
        audioSource: trackedAudio,
        backend: createMockExportBackend(rec, { failMuxOnPacket: 2 }),
      }),
    ).rejects.toThrow(/mux/i);
    expect(pass2FinallyCalled).toBe(true);
  });
});
