import {
  GPU_TEX_USAGE_COPY_DST,
  GPU_TEX_USAGE_RENDER_ATTACHMENT,
  GPU_TEX_USAGE_TEXTURE_BINDING,
  type ICompositorTextureHandle,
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
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import type { StageHandleAuditor } from "./stage-handle-auditor";
import type { StageMediaCache } from "./stage-media-cache";
import { renderClipToScratchCanvas } from "./stage-playback-helpers";
import type { StudioMediaBinItem } from "./types";

const UPLOAD_TEXTURE_USAGE =
  GPU_TEX_USAGE_TEXTURE_BINDING | GPU_TEX_USAGE_COPY_DST | GPU_TEX_USAGE_RENDER_ATTACHMENT;

interface BrowserGpuQueue {
  submit(commandBuffers: readonly object[]): void;
  writeBuffer(
    buffer: object,
    bufferOffset: number,
    data: ArrayBufferView,
    dataOffset?: number,
    size?: number,
  ): void;
  writeTexture(
    destination: { readonly texture: object },
    data: ArrayBufferView,
    dataLayout: { readonly bytesPerRow: number; readonly rowsPerImage?: number },
    size: { readonly width: number; readonly height: number },
  ): void;
  copyExternalImageToTexture(
    source: { readonly source: unknown },
    destination: { readonly texture: object },
    copySize: { readonly width: number; readonly height: number },
  ): void;
}

interface BrowserGpuDevice extends Omit<IGpuCompositorDevicePort, "queue"> {
  readonly queue: BrowserGpuQueue;
  destroy?(): void;
}

interface BrowserGpuAdapter {
  requestDevice(): Promise<BrowserGpuDevice | null>;
}

interface BrowserGpuNavigator {
  requestAdapter(): Promise<BrowserGpuAdapter | null>;
}

interface BrowserGpuCanvasContext {
  configure(config: {
    readonly device: BrowserGpuDevice;
    readonly format: "rgba8unorm";
    readonly alphaMode: "opaque" | "premultiplied";
  }): void;
  getCurrentTexture(): IGpuTextureHandle;
}

interface PooledLayerTexture {
  readonly texture: ICompositorTextureHandle;
  readonly width: number;
  readonly height: number;
}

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

function getBrowserGpu(): BrowserGpuNavigator | null {
  if (typeof navigator === "undefined") return null;
  const gpu = (navigator as unknown as { readonly gpu?: BrowserGpuNavigator }).gpu;
  return gpu !== undefined && typeof gpu.requestAdapter === "function" ? gpu : null;
}

function findSceneClip(model: TimelineViewModel, clipId: string): TimelineItemView | null {
  for (const track of model.tracks) {
    if (track.hidden === true || track.kind === "audio") continue;
    for (const item of track.items) {
      if (item.id === clipId) return item;
    }
  }
  return null;
}

function findBinItem(
  binItems: readonly StudioMediaBinItem[],
  item: TimelineItemView,
): StudioMediaBinItem | undefined {
  if (item.sourceId !== undefined) {
    const byId = binItems.find((b) => b.id === item.sourceId);
    if (byId !== undefined) return byId;
  }
  if (item.assetId !== undefined && item.assetId.length > 0) {
    const byAsset = binItems.find((b) => b.assetId === item.assetId);
    if (byAsset !== undefined) return byAsset;
  }
  return binItems.find((b) => b.title === item.label);
}

function acquirePoolTexture(
  pool: Map<string, PooledLayerTexture>,
  device: BrowserGpuDevice,
  clipId: string,
  width: number,
  height: number,
): IGpuTextureHandle {
  const safeW = Math.max(2, Math.round(width));
  const safeH = Math.max(2, Math.round(height));
  const existing = pool.get(clipId);
  if (existing !== undefined && existing.width === safeW && existing.height === safeH) {
    return existing.texture as IGpuTextureHandle;
  }
  existing?.texture.destroy();
  const texture = device.createTexture({
    size: { width: safeW, height: safeH },
    format: "rgba8unorm",
    usage: UPLOAD_TEXTURE_USAGE,
  });
  pool.set(clipId, { texture, width: safeW, height: safeH });
  return texture as IGpuTextureHandle;
}

function tryWrapVideoFrame(
  source: HTMLVideoElement,
  auditor: StageHandleAuditor,
): { readonly uploadSource: unknown; readonly release: () => void } {
  const VideoFrameCtor = (
    globalThis as unknown as {
      readonly VideoFrame?: new (src: HTMLVideoElement) => { close(): void };
    }
  ).VideoFrame;
  if (typeof VideoFrameCtor !== "function") {
    return { uploadSource: source, release: () => undefined };
  }
  try {
    const frame = new VideoFrameCtor(source);
    return { uploadSource: frame, release: auditor.trackVideoFrame(frame) };
  } catch {
    return { uploadSource: source, release: () => undefined };
  }
}

function resolveFramePtsFlicks(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  isPlaying: boolean,
  fallbackPtsFlicks: number,
): number {
  const isVideo = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement;
  if (!isVideo || !isPlaying || !Number.isFinite(source.currentTime)) return fallbackPtsFlicks;
  return Math.round(source.currentTime * FLICKS_PER_SECOND);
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
