import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ExportProgress,
  ExportTimelineParams,
  ExportTimelineResult,
} from "@muejam/media-engine";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, test } from "vitest";
import {
  computeEtaSeconds,
  ExportController,
  type ExportControllerState,
  type PreparedExportRuntime,
} from "../../src/features/export/export-controller";
import {
  buildExportFileName,
  createExportSettingsFromPreset,
  EXPORT_PRESETS,
  formatFlicksAsTimecode,
  parseSecondsToFlicks,
  resolveCodecForContainer,
  validateExportRange,
  validateExportSettings,
} from "../../src/features/export/export-presets";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const TEN_SEC_FLICKS = 10 * FLICKS_PER_SECOND;
const EXPORT_DIR = resolve(TEST_DIR, "../../src/features/export");
const MENU_FILE = resolve(TEST_DIR, "../../src/features/studio/studio-export-menu.tsx");

function makeFakeResult(params: ExportTimelineParams): ExportTimelineResult {
  const totalFrames = Math.round(params.durationSec * params.fps);
  return {
    exportId: params.exportId,
    containerExt: params.exportPipeline === "webcodecs-webm" ? "webm" : "mp4",
    videoCodec: params.exportPipeline === "webcodecs-webm" ? "vp09.00.40.08" : "avc1.640028",
    audioCodec: "mp4a.40.2",
    byteLength: 1024 * 64,
    videoFrameCount: totalFrames,
    audioFrameCount: Math.round(params.durationSec * 48_000),
    durationSec: params.durationSec,
    widthPx: params.widthPx,
    heightPx: params.heightPx,
    fps: params.fps,
    mastering: null,
    validation: null,
    elapsedMs: 1200,
  };
}

function makeFakeRuntime(onCleanup: () => void): PreparedExportRuntime {
  return {
    params: {
      blobStore: {
        openExportStream: async () => ({
          writable: new WritableStream(),
          commit: async () => {},
          abort: async () => {},
        }),
      },
      frameRenderer: {
        renderFrameAtIndex: async (_idx, timestampUs) => ({
          timestamp: timestampUs,
          duration: 33_333,
          displayWidth: 1920,
          displayHeight: 1080,
          close: () => {},
        }),
      },
    },
    getDownloadBlob: async () => new Blob(["fake-video"], { type: "video/mp4" }),
    cleanup: onCleanup,
  };
}

describe("export-presets", () => {
  test("defines all five Tier-1 presets with valid defaults", () => {
    const ids = EXPORT_PRESETS.map((p) => p.id);
    expect(ids).toEqual(["1080p30", "1080p60", "4k30", "vertical-9x16", "square-1x1"]);
    for (const preset of EXPORT_PRESETS) {
      const settings = createExportSettingsFromPreset(preset.id);
      const res = validateExportSettings(settings, TEN_SEC_FLICKS);
      expect(res.ok).toBe(true);
      expect(settings.widthPx % 2).toBe(0);
      expect(settings.heightPx % 2).toBe(0);
      expect(settings.codec).toBe(resolveCodecForContainer(settings.container));
    }
  });

  test("validates exact Flicks full and custom ranges", () => {
    expect(validateExportRange({ mode: "full" }, TEN_SEC_FLICKS)).toEqual({
      ok: true,
      startFlicks: 0,
      endFlicks: TEN_SEC_FLICKS,
      durationFlicks: TEN_SEC_FLICKS,
      durationSec: 10,
    });
    expect(
      validateExportRange(
        { mode: "range", startFlicks: 2 * FLICKS_PER_SECOND, endFlicks: 7 * FLICKS_PER_SECOND },
        TEN_SEC_FLICKS,
      ),
    ).toEqual({
      ok: true,
      startFlicks: 2 * FLICKS_PER_SECOND,
      endFlicks: 7 * FLICKS_PER_SECOND,
      durationFlicks: 5 * FLICKS_PER_SECOND,
      durationSec: 5,
    });
  });

  test("rejects invalid ranges, dimensions, and container/codec mismatch", () => {
    expect(validateExportRange({ mode: "full" }, 0).ok).toBe(false);
    expect(
      validateExportRange({ mode: "range", startFlicks: -1, endFlicks: 1000 }, TEN_SEC_FLICKS).ok,
    ).toBe(false);
    expect(
      validateExportRange(
        { mode: "range", startFlicks: 5 * FLICKS_PER_SECOND, endFlicks: 5 * FLICKS_PER_SECOND },
        TEN_SEC_FLICKS,
      ).ok,
    ).toBe(false);
    expect(
      validateExportRange(
        { mode: "range", startFlicks: 0, endFlicks: TEN_SEC_FLICKS + 1 },
        TEN_SEC_FLICKS,
      ).ok,
    ).toBe(false);
    expect(
      validateExportRange({ mode: "range", startFlicks: 0.5, endFlicks: 1000 }, TEN_SEC_FLICKS).ok,
    ).toBe(false);

    const oddWidth = { ...createExportSettingsFromPreset("1080p30"), widthPx: 1921 };
    expect(validateExportSettings(oddWidth, TEN_SEC_FLICKS).ok).toBe(false);

    const mismatch = {
      ...createExportSettingsFromPreset("1080p30"),
      container: "webm" as const,
      codec: "avc" as const,
    };
    expect(validateExportSettings(mismatch, TEN_SEC_FLICKS).ok).toBe(false);
  });

  test("formats filenames, timecodes, and parses seconds to integer Flicks", () => {
    expect(buildExportFileName("Cairo Reel 01!", "mp4")).toBe("cairo-reel-01.mp4");
    expect(formatFlicksAsTimecode(65.5 * FLICKS_PER_SECOND)).toBe("01:05.50");
    expect(parseSecondsToFlicks("2.5")).toBe(Math.round(2.5 * FLICKS_PER_SECOND));
    expect(parseSecondsToFlicks("-1")).toBeNull();
    expect(parseSecondsToFlicks("")).toBeNull();
  });
});

describe("ExportController", () => {
  test("tracks progress phases, ETA, completion, and revokes object URL on dispose", async () => {
    const states: ExportControllerState[] = [];
    const revoked: string[] = [];
    let cleanupCount = 0;
    let loadCalls = 0;

    const controller = new ExportController({
      loadPipeline: async () => {
        loadCalls += 1;
        return {
          exportTimeline: async (params) => {
            const steps: ExportProgress[] = [
              {
                phase: "audio_pass1",
                fraction: 0,
                framesEncoded: 0,
                totalFrames: 300,
                elapsedMs: 100,
              },
              {
                phase: "render_and_encode",
                fraction: 0.5,
                framesEncoded: 150,
                totalFrames: 300,
                elapsedMs: 2_000,
              },
              {
                phase: "validate",
                fraction: 1,
                framesEncoded: 300,
                totalFrames: 300,
                elapsedMs: 4_000,
              },
            ];
            for (const step of steps) params.onProgress?.(step);
            return makeFakeResult(params);
          },
        };
      },
      prepareRuntime: async () => makeFakeRuntime(() => (cleanupCount += 1)),
      onStateChange: (next) => states.push(next),
      createObjectUrl: () => "blob:mock-export-1",
      revokeObjectUrl: (url) => revoked.push(url),
    });

    const result = await controller.start({
      title: "Demo Cut",
      settings: createExportSettingsFromPreset("1080p30"),
      timelineDurationFlicks: TEN_SEC_FLICKS,
    });

    expect(loadCalls).toBe(1);
    expect(result?.videoFrameCount).toBe(300);
    expect(states.map((s) => s.phase)).toEqual([
      "preparing",
      "pass1-loudness",
      "encoding",
      "validating",
      "done",
    ]);
    const encodingState = states.find((s) => s.phase === "encoding");
    expect(encodingState?.etaSeconds).toBeCloseTo(2, 4);
    expect(controller.getState().downloadUrl).toBe("blob:mock-export-1");
    expect(controller.getState().fileName).toBe("demo-cut.mp4");
    expect(cleanupCount).toBe(1);

    controller.dispose();
    expect(revoked).toEqual(["blob:mock-export-1"]);
  });

  test("cancels cleanly via AbortSignal with zero leaked handles", async () => {
    const states: ExportControllerState[] = [];
    let cleanupCount = 0;
    let sawAbort = false;

    const controller = new ExportController({
      loadPipeline: async () => ({
        exportTimeline: async (params) =>
          await new Promise<ExportTimelineResult>((_resolve, reject) => {
            params.signal?.addEventListener("abort", () => {
              sawAbort = true;
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      }),
      prepareRuntime: async () => makeFakeRuntime(() => (cleanupCount += 1)),
      onStateChange: (next) => states.push(next),
    });

    const runPromise = controller.start({
      title: "Cancel Test",
      settings: createExportSettingsFromPreset("1080p30"),
      timelineDurationFlicks: TEN_SEC_FLICKS,
    });
    await Promise.resolve();
    await Promise.resolve();
    controller.cancel();
    const res = await runPromise;

    expect(res).toBeNull();
    expect(sawAbort).toBe(true);
    expect(controller.getState().phase).toBe("cancelled");
    expect(controller.isRunning()).toBe(false);
    expect(cleanupCount).toBe(1);
    expect(states.some((s) => s.phase === "cancelled")).toBe(true);
  });

  test("recovers from pipeline errors and supports retry", async () => {
    let attempt = 0;
    const controller = new ExportController({
      loadPipeline: async () => ({
        exportTimeline: async (params) => {
          attempt += 1;
          if (attempt === 1) throw new Error("Encoder init failed");
          return makeFakeResult(params);
        },
      }),
      prepareRuntime: async () => makeFakeRuntime(() => {}),
      createObjectUrl: () => "blob:mock-export-2",
      revokeObjectUrl: () => {},
    });

    const failed = await controller.start({
      title: "Retry Test",
      settings: createExportSettingsFromPreset("1080p30"),
      timelineDurationFlicks: TEN_SEC_FLICKS,
    });
    expect(failed).toBeNull();
    expect(controller.getState().phase).toBe("error");
    expect(controller.getState().errorMessage).toContain("Encoder init failed");

    const succeeded = await controller.start({
      title: "Retry Test",
      settings: createExportSettingsFromPreset("1080p30"),
      timelineDurationFlicks: TEN_SEC_FLICKS,
    });
    expect(succeeded).not.toBeNull();
    expect(controller.getState().phase).toBe("done");
    controller.dispose();
  });

  test("computes ETA strictly inside open interval (0, 1)", () => {
    expect(computeEtaSeconds(0, 1000)).toBeNull();
    expect(computeEtaSeconds(1, 1000)).toBeNull();
    expect(computeEtaSeconds(0.25, 2000)).toBeCloseTo(6, 5);
  });
});

describe("export bundle and hygiene guards", () => {
  test("studio-export-menu has zero eager mediabunny or export pipeline imports", () => {
    const source = readFileSync(MENU_FILE, "utf8");
    expect(source).not.toMatch(/from\s+["']mediabunny["']/);
    expect(source).not.toMatch(/from\s+["']@muejam\/media-engine["']/);
    expect(source).not.toMatch(/export\/pipeline/);
    expect(source).toContain('lazy(() => import("../export/export-dialog"))');
  });

  test("export feature files stay <= 400 LOC with zero @muejam/db or test files in src", () => {
    const entries = readdirSync(EXPORT_DIR);
    for (const entry of entries) {
      expect(entry).not.toMatch(/\.test\./);
      const content = readFileSync(join(EXPORT_DIR, entry), "utf8");
      const lines = content.split(/\r?\n/).length;
      expect(lines).toBeLessThanOrEqual(400);
      expect(content).not.toContain("@muejam/db");
      expect(content).not.toMatch(/from\s+["']mediabunny["']/);
    }
  });
});
