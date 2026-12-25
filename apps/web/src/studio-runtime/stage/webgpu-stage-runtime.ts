import {
  type IGpuCompositorDevicePort,
  type IGpuDeviceLostInfo,
  type IGpuTextureHandle,
  WebGpuCompositor,
} from "@muejam/media-engine/gpu";
import type {
  AcquiredVideoFrame,
  ICompositorPort,
  IVideoFrameProvider,
} from "@muejam/media-engine/playback";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import type { StageHandleAuditor } from "./stage-handle-auditor";
import type { StageMediaCache } from "./stage-media-cache";
import { renderClipToScratchCanvas } from "./stage-playback-helpers";
import type { StudioMediaBinItem } from "./types";

import {
  acquirePoolTexture,
  type BrowserGpuAdapter,
  type BrowserGpuCanvasContext,
  type BrowserGpuDevice,
  findBinItem,
  findSceneClip,
  getBrowserGpu,
  type PooledLayerTexture,
  resolveFramePtsFlicks,
  tryWrapVideoFrame,
} from "./webgpu-stage-resources";

export interface WebGpuStageRuntime {
  readonly compositor: ICompositorPort;
  readonly frameProvider: IVideoFrameProvider;
  readonly targetTexture: IGpuTextureHandle;
  dispose(): void;
}

export interface WebGpuStageRuntimeOptions {
  readonly canvas: HTMLCanvasElement;
  readonly mediaCache: StageMediaCache;
  readonly auditor: StageHandleAuditor;
  readonly getScene: () => {
    readonly model: TimelineViewModel;
    readonly binItems: readonly StudioMediaBinItem[];
    readonly playheadFlicks: number;
    readonly isPlaying: boolean;
  };
  readonly onDeviceLost?: (message: string) => void;
}

function uploadDrawableToFrame(params: {
  readonly device: BrowserGpuDevice;
  readonly pool: Map<string, PooledLayerTexture>;
  readonly auditor: StageHandleAuditor;
  readonly clipId: string;
  readonly assetId: string;
  readonly drawable: {
    readonly source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
    readonly width: number;
    readonly height: number;
  };
  readonly isPlaying: boolean;
  readonly sourcePtsFlicks: number;
}): AcquiredVideoFrame | null {
  const tex = acquirePoolTexture(
    params.pool,
    params.device,
    params.clipId,
    params.drawable.width,
    params.drawable.height,
  );
  const isVideo =
    typeof HTMLVideoElement !== "undefined" && params.drawable.source instanceof HTMLVideoElement;
  const wrapped = isVideo
    ? tryWrapVideoFrame(params.drawable.source as HTMLVideoElement, params.auditor)
    : { uploadSource: params.drawable.source, release: () => undefined };
  try {
    params.device.queue.copyExternalImageToTexture(
      { source: wrapped.uploadSource },
      { texture: tex },
      { width: tex.width, height: tex.height },
    );
  } catch {
    wrapped.release();
    return null;
  }
  const framePts = resolveFramePtsFlicks(
    params.drawable.source,
    params.isPlaying,
    params.sourcePtsFlicks,
  );
  return {
    frameSourcePtsFlicks: framePts,
    lease: {
      texture: tex,
      cacheKey: {
        assetSha256: params.assetId,
        variant: "proxy",
        ptsFlicks: framePts,
        format: "rgba8unorm",
      },
      release: wrapped.release,
    },
  };
}

function uploadScratchToFrame(params: {
  readonly device: BrowserGpuDevice;
  readonly pool: Map<string, PooledLayerTexture>;
  readonly canvas: HTMLCanvasElement;
  readonly item: TimelineItemView;
  readonly label: string;
  readonly sourcePtsFlicks: number;
}): AcquiredVideoFrame {
  renderClipToScratchCanvas(params.canvas, params.item, params.label);
  const tex = acquirePoolTexture(
    params.pool,
    params.device,
    params.item.id,
    params.canvas.width,
    params.canvas.height,
  );
  params.device.queue.copyExternalImageToTexture(
    { source: params.canvas },
    { texture: tex },
    { width: tex.width, height: tex.height },
  );
  return {
    frameSourcePtsFlicks: params.sourcePtsFlicks,
    lease: {
      texture: tex,
      cacheKey: {
        assetSha256: params.item.id,
        variant: "proxy",
        ptsFlicks: params.sourcePtsFlicks,
        format: "rgba8unorm",
      },
      release: () => undefined,
    },
  };
}

function createStageFrameProvider(
  device: BrowserGpuDevice,
  options: WebGpuStageRuntimeOptions,
  pool: Map<string, PooledLayerTexture>,
): { readonly provider: IVideoFrameProvider; readonly disposeScratch: () => void } {
  let scratchCanvas: HTMLCanvasElement | null = null;
  const ensureScratch = (w: number, h: number): HTMLCanvasElement | null => {
    if (typeof document === "undefined") return null;
    if (scratchCanvas === null) scratchCanvas = document.createElement("canvas");
    if (scratchCanvas.width !== w || scratchCanvas.height !== h) {
      scratchCanvas.width = w;
      scratchCanvas.height = h;
    }
    return scratchCanvas;
  };

  const provider: IVideoFrameProvider = {
    acquireFrameAtSourcePts: (
      clipId: string,
      sourcePtsFlicks: number,
    ): AcquiredVideoFrame | null => {
      const scene = options.getScene();
      const item = findSceneClip(scene.model, clipId);
      if (item === null) return null;
      const bin = findBinItem(scene.binItems, item);
      const drawable =
        item.mediaKind === "caption"
          ? null
          : options.mediaCache.getDrawable(item, bin, scene.playheadFlicks, scene.isPlaying);
      if (drawable !== null) {
        return uploadDrawableToFrame({
          device,
          pool,
          auditor: options.auditor,
          clipId,
          assetId: item.assetId ?? clipId,
          drawable,
          isPlaying: scene.isPlaying,
          sourcePtsFlicks,
        });
      }
      const canvas = ensureScratch(
        Math.max(2, options.canvas.width),
        Math.max(2, options.canvas.height),
      );
      if (canvas === null) return null;
      return uploadScratchToFrame({
        device,
        pool,
        canvas,
        item,
        label: bin?.title ?? item.label,
        sourcePtsFlicks,
      });
    },
  };

  return {
    provider,
    disposeScratch: () => {
      scratchCanvas = null;
    },
  };
}

/**
 * Lazily initializes a real `T-014` `WebGpuCompositor` bound to the stage `<canvas>`.
 * Returns `null` cleanly when WebGPU is unavailable (allowing graceful 2D fallback).
 */
export async function createWebGpuStageRuntime(
  options: WebGpuStageRuntimeOptions,
): Promise<WebGpuStageRuntime | null> {
  const gpu = getBrowserGpu();
  if (gpu === null) return null;
  let adapter: BrowserGpuAdapter | null = null;
  let device: BrowserGpuDevice | null = null;
  try {
    adapter = await gpu.requestAdapter();
    if (adapter === null) return null;
    device = await adapter.requestDevice();
    if (device === null) return null;
  } catch {
    return null;
  }
  const gpuContext = options.canvas.getContext("webgpu") as BrowserGpuCanvasContext | null;
  if (gpuContext === null) {
    device.destroy?.();
    return null;
  }
  try {
    gpuContext.configure({ device, format: "rgba8unorm", alphaMode: "opaque" });
  } catch {
    device.destroy?.();
    return null;
  }

  const pool = new Map<string, PooledLayerTexture>();
  const compositor = new WebGpuCompositor(device as unknown as IGpuCompositorDevicePort, {
    targetFormat: "rgba8unorm",
    hdrToneMapEnabled: true,
    onDeviceLost: (info: IGpuDeviceLostInfo) => {
      options.onDeviceLost?.(info.message || "WebGPU device lost.");
    },
  });
  const { provider, disposeScratch } = createStageFrameProvider(device, options, pool);

  const targetTexture: IGpuTextureHandle = {
    get width() {
      return options.canvas.width;
    },
    get height() {
      return options.canvas.height;
    },
    format: "rgba8unorm",
    createView: () => gpuContext.getCurrentTexture().createView(),
    destroy: () => undefined,
  };

  return {
    compositor,
    frameProvider: provider,
    targetTexture,
    dispose: () => {
      for (const entry of pool.values()) entry.texture.destroy();
      pool.clear();
      disposeScratch();
      compositor.dispose();
      device?.destroy?.();
    },
  };
}
