import {
  type ICompositorTextureHandle,
  type IGpuBufferHandle,
  type IGpuCompositorCommandEncoderPort,
  type IGpuCompositorDevicePort,
  type IGpuResourceHandle,
  WebGpuCompositor,
} from "@muejam/media-engine/gpu";
import { FLICKS_PER_MS, type IVideoFrameProvider } from "@muejam/media-engine/playback";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it, vi } from "vitest";
import { createLocalSabPlaybackBridge } from "../../../src/studio-runtime/stage/default-bridge";
import {
  StageHandleAuditor,
  withManagedAudioData,
} from "../../../src/studio-runtime/stage/stage-handle-auditor";
import { StagePlaybackEngine } from "../../../src/studio-runtime/stage/stage-playback-engine";
import {
  createIdentityTransform,
  type TimelineViewModel,
} from "../../../src/studio-runtime/timeline/types";

function createMockGpuDevice(): {
  readonly device: IGpuCompositorDevicePort;
  readonly submitCount: () => number;
  readonly destroyedTextures: () => number;
} {
  let submits = 0;
  let destroyed = 0;
  const device: IGpuCompositorDevicePort = {
    limits: { maxTextureDimension2D: 8192, minUniformBufferOffsetAlignment: 256 },
    createTexture: (desc) => {
      const tex: ICompositorTextureHandle = {
        width: desc.size.width,
        height: desc.size.height,
        format: desc.format,
        createView: () => ({}),
        destroy: () => {
          destroyed += 1;
        },
      };
      return tex;
    },
    createBuffer: (desc): IGpuBufferHandle => ({
      size: desc.size,
      usage: desc.usage,
      destroy: () => undefined,
    }),
    importExternalTexture: () => ({}),
    createShaderModule: () => ({}),
    createSampler: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createRenderPipeline: () => ({}),
    createBindGroup: () => ({}),
    createCommandEncoder: (): IGpuCompositorCommandEncoderPort => ({
      beginRenderPass: () => ({
        setPipeline: () => undefined,
        setBindGroup: () => undefined,
        setVertexBuffer: () => undefined,
        draw: () => undefined,
        end: () => undefined,
      }),
      finish: (): IGpuResourceHandle => ({}),
    }),
    queue: {
      submit: () => {
        submits += 1;
      },
      writeBuffer: () => undefined,
      writeTexture: () => undefined,
    },
  };
  return {
    device,
    submitCount: () => submits,
    destroyedTextures: () => destroyed,
  };
}

function createFakeCanvas(width = 1280, height = 720): HTMLCanvasElement {
  const dataset: Record<string, string> = {};
  const ctx2d = {
    imageSmoothingEnabled: true,
    imageSmoothingQuality: "high",
    globalAlpha: 1,
    fillStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
  };
  return {
    width,
    height,
    dataset,
    getContext: (kind: string) => (kind === "2d" ? ctx2d : null),
  } as unknown as HTMLCanvasElement;
}

function buildModel(): TimelineViewModel {
  return {
    durationFlicks: 10 * FLICKS_PER_SECOND,
    fpsNum: 30,
    fpsDen: 1,
    tracks: [
      {
        trackId: "trk-main",
        kind: "main",
        label: "Video 1",
        items: [
          {
            id: "clip-a",
            kind: "clip",
            label: "Intro",
            mediaKind: "video",
            startFlicks: 0,
            durationFlicks: 5 * FLICKS_PER_SECOND,
            sourceInFlicks: 0,
            speedMultiplier: 1,
            transform: createIdentityTransform("contain"),
          },
        ],
      },
      {
        trackId: "trk-hidden",
        kind: "overlay",
        label: "Hidden Overlay",
        hidden: true,
        items: [
          {
            id: "clip-hidden",
            kind: "clip",
            label: "Hidden",
            mediaKind: "video",
            startFlicks: 0,
            durationFlicks: 5 * FLICKS_PER_SECOND,
            transform: createIdentityTransform("contain"),
          },
        ],
      },
    ],
  };
}

describe("T-039 StagePlaybackEngine WebGPU compositor, audio master sync, and handle hygiene", () => {
  it("renders via T-014 WebGpuCompositor synced within ±15 ms and closes every VideoFrame/AudioData handle", () => {
    const { device, submitCount } = createMockGpuDevice();
    const compositor = new WebGpuCompositor(device, { targetFormat: "rgba8unorm" });
    const auditor = new StageHandleAuditor();
    const bridge = createLocalSabPlaybackBridge(10 * FLICKS_PER_SECOND);
    const canvas = createFakeCanvas();
    const driftEl = { textContent: "" } as unknown as HTMLElement;

    const frameOrder: string[] = [];
    const origSubmit = device.queue.submit;
    device.queue.submit = (bufs) => {
      frameOrder.push("submit");
      origSubmit(bufs);
    };

    const frameProvider: IVideoFrameProvider = {
      acquireFrameAtSourcePts: (clipId, sourcePtsFlicks) => {
        const fakeFrame = {
          close: () => {
            frameOrder.push("close");
          },
        };
        const closeFrame = auditor.trackVideoFrame(fakeFrame);
        return {
          frameSourcePtsFlicks: sourcePtsFlicks + 4 * FLICKS_PER_MS,
          lease: {
            texture: {
              width: 1280,
              height: 720,
              format: "rgba8unorm",
              createView: () => ({}),
              destroy: () => undefined,
            },
            cacheKey: {
              assetSha256: clipId,
              variant: "proxy",
              ptsFlicks: sourcePtsFlicks,
              format: "rgba8unorm",
            },
            release: () => closeFrame(),
          },
        };
      },
    };

    const engine = new StagePlaybackEngine({
      canvas,
      bridge,
      model: buildModel(),
      binItems: [],
      driftEl,
      compositor,
      frameProvider,
      handleAuditor: auditor,
    });

    bridge.seekToFlicks(FLICKS_PER_SECOND);
    engine.renderOnce(100);
    bridge.seekToFlicks(2 * FLICKS_PER_SECOND);
    engine.renderOnce(116.6);

    const metrics = engine.getMetrics();
    const telemetry = engine.getHandleTelemetry();
    const driftMs = Math.abs(metrics.lastDriftFlicks) / FLICKS_PER_MS;

    expect(telemetry.rendererMode).toBe("webgpu");
    expect(submitCount()).toBeGreaterThanOrEqual(2);
    expect(metrics.presentedFrames).toBeGreaterThanOrEqual(2);
    expect(driftMs).toBeLessThanOrEqual(15);
    expect(telemetry.openVideoFrames).toBe(0);
    expect(telemetry.openAudioData).toBe(0);
    expect(telemetry.totalVideoFramesClosed).toBe(telemetry.totalVideoFramesOpened);
    expect(telemetry.totalVideoFramesClosed).toBeGreaterThanOrEqual(2);
    // queue.submit() MUST precede frame.close() on every presented frame.
    const firstSubmit = frameOrder.indexOf("submit");
    const firstClose = frameOrder.indexOf("close");
    expect(firstSubmit).toBeGreaterThanOrEqual(0);
    expect(firstClose).toBeGreaterThan(firstSubmit);
    expect(canvas.dataset.renderer).toBe("webgpu");
    expect(canvas.dataset.openVideoFrames).toBe("0");
    expect(canvas.dataset.openAudioData).toBe("0");

    // AudioData handle helper always closes in finally even when copyTo throws.
    let closedOk = 0;
    const okResult = withManagedAudioData(
      auditor,
      {
        close: () => {
          closedOk += 1;
        },
      },
      () => 42,
    );
    expect(okResult).toBe(42);
    expect(closedOk).toBe(1);
    expect(() =>
      withManagedAudioData(
        auditor,
        {
          close: () => {
            closedOk += 1;
          },
        },
        () => {
          throw new Error("copyTo boom");
        },
      ),
    ).toThrow("copyTo boom");
    expect(closedOk).toBe(2);
    expect(auditor.snapshot().openAudioData).toBe(0);

    engine.dispose();
    compositor.dispose();
    bridge.dispose();
    expect(engine.getHandleTelemetry().openVideoFrames).toBe(0);
    expect(engine.getHandleTelemetry().openAudioData).toBe(0);
  });

  it("falls back cleanly to 2D canvas when WebGPU is unavailable", () => {
    const bridge = createLocalSabPlaybackBridge(10 * FLICKS_PER_SECOND);
    const canvas = createFakeCanvas();
    const engine = new StagePlaybackEngine({
      canvas,
      bridge,
      model: buildModel(),
      binItems: [],
      disableWebGpu: true,
    });

    engine.renderOnce(50);
    expect(engine.getHandleTelemetry().rendererMode).toBe("fallback-2d");
    expect(canvas.dataset.renderer).toBe("fallback-2d");
    expect(engine.getHandleTelemetry().openVideoFrames).toBe(0);

    engine.dispose();
    bridge.dispose();
  });
});
