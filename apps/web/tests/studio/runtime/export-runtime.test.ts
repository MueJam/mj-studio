import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExportTimelineParams, ExportTimelineResult } from "@muejam/media-engine";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, test } from "vitest";
import {
  ExportController,
  type PreparedExportRuntime,
} from "../../../src/studio-runtime/export/export-controller";
import {
  formatBitrateMbps,
  trapDialogFocusKey,
} from "../../../src/studio-runtime/export/export-dialog-helpers";
import { createExportSettingsFromPreset } from "../../../src/studio-runtime/export/export-presets";
import {
  createBrowserExportRuntime,
  createMemoryExportBlobStore,
  writeChunkAtPosition,
} from "../../../src/studio-runtime/export/export-runtime";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const TEN_SEC_FLICKS = 10 * FLICKS_PER_SECOND;
const RUNTIME_FILE = resolve(TEST_DIR, "../../../src/studio-runtime/export/export-runtime.ts");

function makeResult(params: ExportTimelineParams): ExportTimelineResult {
  const frames = Math.round(params.durationSec * params.fps);
  return {
    exportId: params.exportId,
    containerExt: "mp4",
    videoCodec: "avc1.640028",
    audioCodec: null,
    byteLength: 4096,
    videoFrameCount: frames,
    audioFrameCount: 0,
    durationSec: params.durationSec,
    widthPx: params.widthPx,
    heightPx: params.heightPx,
    fps: params.fps,
    mastering: null,
    validation: null,
    elapsedMs: 100,
  };
}

describe("T-040 verifier regressions", () => {
  test("validation failure revokes prior downloadUrl once and clears it to null", async () => {
    const revoked: string[] = [];
    const controller = new ExportController({
      loadPipeline: async () => ({
        exportTimeline: async (params) => makeResult(params),
      }),
      prepareRuntime: async (): Promise<PreparedExportRuntime> => ({
        params: {
          blobStore: createMemoryExportBlobStore(),
          frameRenderer: {
            renderFrameAtIndex: async (_i, ts) => ({
              timestamp: ts,
              displayWidth: 1920,
              displayHeight: 1080,
              close: () => {},
            }),
          },
        },
        getDownloadBlob: async () => new Blob(["ok"], { type: "video/mp4" }),
      }),
      createObjectUrl: () => "blob:prior-export",
      revokeObjectUrl: (url) => revoked.push(url),
    });

    await controller.start({
      title: "First",
      settings: createExportSettingsFromPreset("1080p30"),
      timelineDurationFlicks: TEN_SEC_FLICKS,
    });
    expect(controller.getState().downloadUrl).toBe("blob:prior-export");

    const invalid = { ...createExportSettingsFromPreset("1080p30"), widthPx: 1921 };
    const res = await controller.start({
      title: "Invalid",
      settings: invalid,
      timelineDurationFlicks: TEN_SEC_FLICKS,
    });

    expect(res).toBeNull();
    expect(controller.getState().phase).toBe("error");
    expect(controller.getState().downloadUrl).toBeNull();
    expect(revoked).toEqual(["blob:prior-export"]);

    controller.dispose();
    expect(revoked).toEqual(["blob:prior-export"]);
  });

  test("createBrowserExportRuntime lazily wires T-018 backend and validator with random-access blob store", async () => {
    const source = readFileSync(RUNTIME_FILE, "utf8");
    expect(source).not.toMatch(/from\s+["']mediabunny["']/);
    expect(source).toContain('import("@muejam/media-engine")');

    let backendCalled = 0;
    let validatorCalled = 0;
    const blobStore = createMemoryExportBlobStore();
    const runtime = await createBrowserExportRuntime(
      {
        exportId: "exp-rt-1",
        settings: createExportSettingsFromPreset("1080p30"),
        startFlicks: 0,
        endFlicks: TEN_SEC_FLICKS,
        durationSec: 10,
        signal: new AbortController().signal,
      },
      {
        blobStore,
        frameRenderer: {
          renderFrameAtIndex: async (_i, ts) => ({
            timestamp: ts,
            displayWidth: 1920,
            displayHeight: 1080,
            close: () => {},
          }),
        },
        loadMediaEngine: async () => ({
          createMediabunnyExportBackend: () => {
            backendCalled += 1;
            return {
              createOutputAndEncoders: async () => {
                throw new Error("stub");
              },
            };
          },
          createMediabunnyPostMuxValidator: () => {
            validatorCalled += 1;
            return {
              validate: async () => ({
                valid: true,
                byteLength: 5,
                durationSec: 10,
                lumaVariances: [0.1],
              }),
            };
          },
        }),
      },
    );

    expect(backendCalled).toBe(1);
    expect(validatorCalled).toBe(1);
    expect(runtime.params.backend).toBeDefined();
    expect(runtime.params.postMuxValidator).toBeDefined();

    const stream = await blobStore.openExportStream("exp-rt-1", "mp4");
    const writer = stream.writable.getWriter();
    await writer.write({ type: "write", position: 4, data: new Uint8Array([5, 6, 7]) });
    await writer.write({ type: "write", position: 0, data: new Uint8Array([1, 2, 3, 4]) });
    writer.releaseLock();
    await stream.commit();

    const blob = await runtime.getDownloadBlob?.();
    expect(blob).not.toBeNull();
    expect(Array.from(new Uint8Array(await (blob as Blob).arrayBuffer()))).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);

    await runtime.params.deleteExport?.("exp-rt-1", "mp4");
    expect(blobStore.hasExport("exp-rt-1", "mp4")).toBe(false);
    runtime.cleanup?.();
  });

  test("writeChunkAtPosition grows buffer cleanly for out-of-order writes", () => {
    const buf = { bytes: new Uint8Array(8), length: 0 };
    writeChunkAtPosition(buf, { type: "write", position: 10, data: new Uint8Array([9, 8]) });
    writeChunkAtPosition(buf, { type: "write", position: 0, data: new Uint8Array([1, 2]) });
    expect(buf.length).toBe(12);
    expect(buf.bytes[0]).toBe(1);
    expect(buf.bytes[10]).toBe(9);
    expect(buf.bytes[11]).toBe(8);
  });

  test("trapDialogFocusKey wraps Tab and Shift+Tab inside modal, and formatBitrateMbps preserves 0.25", () => {
    let focused: string | null = null;
    const first = { focus: () => (focused = "first") } as unknown as HTMLElement;
    const last = { focus: () => (focused = "last") } as unknown as HTMLElement;
    const container = {
      querySelectorAll: () => [first, last] as unknown as NodeListOf<HTMLElement>,
    };
    let prevented = false;
    const wrapForward = trapDialogFocusKey(container, last as unknown as Element, {
      key: "Tab",
      shiftKey: false,
      preventDefault: () => (prevented = true),
    });
    expect(wrapForward).toBe(true);
    expect(prevented).toBe(true);
    expect(focused).toBe("first");

    prevented = false;
    const wrapBack = trapDialogFocusKey(container, first as unknown as Element, {
      key: "Tab",
      shiftKey: true,
      preventDefault: () => (prevented = true),
    });
    expect(wrapBack).toBe(true);
    expect(prevented).toBe(true);
    expect(focused).toBe("last");

    expect(formatBitrateMbps(250_000)).toBe("0.25");
    expect(formatBitrateMbps(8_000_000)).toBe("8");
  });
});
