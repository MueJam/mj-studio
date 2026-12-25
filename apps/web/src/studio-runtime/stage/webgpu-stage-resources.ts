import {
  GPU_TEX_USAGE_COPY_DST,
  GPU_TEX_USAGE_RENDER_ATTACHMENT,
  GPU_TEX_USAGE_TEXTURE_BINDING,
  type ICompositorTextureHandle,
  type IGpuCompositorDevicePort,
  type IGpuTextureHandle,
} from "@muejam/media-engine/gpu";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import type { StageHandleAuditor } from "./stage-handle-auditor";
import type { StudioMediaBinItem } from "./types";

const UPLOAD_TEXTURE_USAGE =
  GPU_TEX_USAGE_TEXTURE_BINDING | GPU_TEX_USAGE_COPY_DST | GPU_TEX_USAGE_RENDER_ATTACHMENT;

export interface BrowserGpuQueue {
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
export interface BrowserGpuDevice extends Omit<IGpuCompositorDevicePort, "queue"> {
  readonly queue: BrowserGpuQueue;
  destroy?(): void;
}
export interface BrowserGpuAdapter {
  requestDevice(): Promise<BrowserGpuDevice | null>;
}
export interface BrowserGpuNavigator {
  requestAdapter(): Promise<BrowserGpuAdapter | null>;
}
export interface BrowserGpuCanvasContext {
  configure(config: {
    readonly device: BrowserGpuDevice;
    readonly format: "rgba8unorm";
    readonly alphaMode: "opaque" | "premultiplied";
  }): void;
  getCurrentTexture(): IGpuTextureHandle;
}
export interface PooledLayerTexture {
  readonly texture: ICompositorTextureHandle;
  readonly width: number;
  readonly height: number;
}

export function getBrowserGpu(): BrowserGpuNavigator | null {
  if (typeof navigator === "undefined") return null;
  const gpu = (navigator as unknown as { readonly gpu?: BrowserGpuNavigator }).gpu;
  return gpu !== undefined && typeof gpu.requestAdapter === "function" ? gpu : null;
}

export function findSceneClip(model: TimelineViewModel, clipId: string): TimelineItemView | null {
  for (const track of model.tracks) {
    if (track.hidden === true || track.kind === "audio") continue;
    for (const item of track.items) {
      if (item.id === clipId) return item;
    }
  }
  return null;
}

export function findBinItem(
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

export function acquirePoolTexture(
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

export function tryWrapVideoFrame(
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

export function resolveFramePtsFlicks(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  isPlaying: boolean,
  fallbackPtsFlicks: number,
): number {
  const isVideo = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement;
  if (!isVideo || !isPlaying || !Number.isFinite(source.currentTime)) return fallbackPtsFlicks;
  return Math.round(source.currentTime * FLICKS_PER_SECOND);
}
