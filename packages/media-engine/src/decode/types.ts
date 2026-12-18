import type { TexturePoolTierMiB } from "../capabilities/types";

/** Decoded source asset variant targeted for cache addressing. */
export type MediaVariant = "proxy" | "master";

/** GPU texture pixel formats supported across SDR (`4 Bpp`) and HDR (`8 Bpp`). */
export type TexturePixelFormat = "rgba8unorm" | "rgba16float";

/** Canonical cache lookup key distinguishing variant, PTS, and SDR/HDR pixel format. */
export interface TextureCacheKey {
  readonly assetSha256: string;
  readonly variant: MediaVariant;
  readonly ptsFlicks: number;
  readonly format: TexturePixelFormat;
}

/** Computes exact positive byte footprint of a 2D `GPUTexture` (`4 Bpp` or `8 Bpp`). */
export function computeTextureByteSize(
  widthPx: number,
  heightPx: number,
  format: TexturePixelFormat,
): number {
  if (!Number.isSafeInteger(widthPx) || !Number.isSafeInteger(heightPx)) {
    throw new RangeError(`Texture dimensions must be safe integers (${widthPx}x${heightPx}).`);
  }
  if (widthPx <= 0 || heightPx <= 0) {
    throw new RangeError(`Texture dimensions must be positive (${widthPx}x${heightPx}).`);
  }
  const bytesPerPixel = format === "rgba16float" ? 8 : 4;
  const byteSize = widthPx * heightPx * bytesPerPixel;
  if (!Number.isSafeInteger(byteSize) || byteSize <= 0) {
    throw new RangeError(`Texture byte size exceeds safe integer range: ${byteSize}`);
  }
  return byteSize;
}

/** Live snapshot of `TieredGpuTextureCache` usage, pins, and LRU counters. */
export interface TexturePoolStats {
  readonly tierMiB: TexturePoolTierMiB;
  readonly maxBudgetBytes: number;
  readonly usedBytes: number;
  readonly entryCount: number;
  readonly pinnedCount: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
}

/** Error raised when pinned textures prevent freeing enough VRAM headroom. */
export class TexturePoolExhaustedError extends Error {
  public readonly requiredBytes: number;
  public readonly availableUnpinnedBytes: number;
  public readonly maxBudgetBytes: number;

  public constructor(
    requiredBytes: number,
    availableUnpinnedBytes: number,
    maxBudgetBytes: number,
  ) {
    super(
      `Texture pool exhausted: required ${requiredBytes} B, unpinned available ${availableUnpinnedBytes} B of ${maxBudgetBytes} B`,
    );
    this.name = "TexturePoolExhaustedError";
    this.requiredBytes = requiredBytes;
    this.availableUnpinnedBytes = availableUnpinnedBytes;
    this.maxBudgetBytes = maxBudgetBytes;
  }
}

/** Error raised when invoking seek operations after session disposal. */
export class DecoderSessionDisposedError extends Error {
  public constructor() {
    super("SeekableVideoDecoderSession has been disposed.");
    this.name = "DecoderSessionDisposedError";
  }
}

/** Structural `VideoFrame` handle closed synchronously inside `try/finally`. */
export interface IDecodedFrameHandle {
  readonly timestamp: number;
  readonly duration?: number | null;
  readonly displayWidth: number;
  readonly displayHeight: number;
  close(): void;
}

/** Structural `GPUTexture` handle managed exclusively by `TieredGpuTextureCache`. */
export interface IGpuTextureHandle {
  readonly width: number;
  readonly height: number;
  readonly format: TexturePixelFormat;
  createView(): unknown;
  destroy(): void;
}

/** Opaque `GPUExternalTexture` handle valid strictly within the synchronous submit turn. */
export type IGpuExternalTextureHandle = object;

/** Opaque `GPUBindGroup`, `GPURenderPipeline`, `GPUSampler`, `GPUShaderModule`, and `GPUCommandBuffer`. */
export type IGpuResourceHandle = object;

/** Structural subset of `GPURenderPassEncoder`. */
export interface IGpuRenderPassPort {
  setPipeline(pipeline: IGpuResourceHandle): void;
  setBindGroup(index: number, bindGroup: IGpuResourceHandle): void;
  draw(vertexCount: number): void;
  end(): void;
}

/** Structural subset of `GPUCommandEncoder`. */
export interface IGpuCommandEncoderPort {
  beginRenderPass(descriptor: {
    readonly colorAttachments: ReadonlyArray<{
      readonly view: unknown;
      readonly loadOp: "clear";
      readonly storeOp: "store";
    }>;
  }): IGpuRenderPassPort;
  finish(): IGpuResourceHandle;
}

/** Minimal WebGPU device port avoiding global `@webgpu/types` dependency churn. */
export interface IGpuDevicePort {
  createTexture(descriptor: {
    readonly size: { readonly width: number; readonly height: number };
    readonly format: TexturePixelFormat;
    readonly usage: number;
  }): IGpuTextureHandle;
  importExternalTexture(descriptor: {
    readonly source: IDecodedFrameHandle;
  }): IGpuExternalTextureHandle;
  createShaderModule(descriptor: { readonly code: string }): IGpuResourceHandle;
  createSampler(descriptor?: {
    readonly magFilter?: "linear" | "nearest";
    readonly minFilter?: "linear" | "nearest";
  }): IGpuResourceHandle;
  createRenderPipeline(descriptor: Record<string, unknown>): IGpuResourceHandle;
  createBindGroup(descriptor: {
    readonly layout: unknown;
    readonly entries: ReadonlyArray<{ readonly binding: number; readonly resource: unknown }>;
  }): IGpuResourceHandle;
  createCommandEncoder(): IGpuCommandEncoderPort;
  readonly queue: {
    submit(commandBuffers: readonly IGpuResourceHandle[]): void;
  };
}

/** Idempotent caller lease keeping a cached `GPUTexture` pinned until `release()`. */
export interface ITextureLease {
  readonly texture: IGpuTextureHandle;
  readonly cacheKey: TextureCacheKey;
  release(): void;
}

/** Dependency-inversion port decoupling `SeekableVideoDecoderSession` from cache internals. */
export interface ITextureCachePort {
  readonly maxBudgetBytes: number;
  getAndPin(key: TextureCacheKey): ITextureLease | null;
  evictToFit(requiredBytes: number): void;
  putAndPin(
    key: TextureCacheKey,
    texture: IGpuTextureHandle,
    widthPx: number,
    heightPx: number,
    format: TexturePixelFormat,
  ): ITextureLease;
  invalidateAll(): number;
  getStats(): TexturePoolStats;
}

/** Synchronous DPB-safe uploader port (`importExternalTexture -> encode -> submit -> close`). */
export interface IGpuFrameUploaderPort {
  uploadVideoFrameToTexture(
    frame: IDecodedFrameHandle,
    widthPx: number,
    heightPx: number,
    format: TexturePixelFormat,
  ): IGpuTextureHandle;
  invalidateDeviceResources(): void;
}

/** Encoded video packet delivered with decode-order index and optional Mediabunny cursor. */
export interface IEncodedPacketChunk {
  readonly data: Uint8Array;
  readonly type: "key" | "delta";
  readonly timestampUs: number;
  readonly durationUs: number;
  readonly decodeIndex: number;
  readonly cursorToken?: unknown;
}

/** O(log N) packet slice query issued by `SeekableVideoDecoderSession`. */
export interface IPacketSliceRequest {
  readonly keyframePtsSec: number;
  readonly startDecodeIndex: number;
  readonly targetDecodeIndex: number;
  readonly maxPackets: number;
  readonly resumeFromCursor?: unknown;
}

/** Narrow container packet reader port enabling cursor-based Mediabunny seeks. */
export interface IPacketSliceReader {
  readPacketSlice(
    request: IPacketSliceRequest,
    signal?: AbortSignal,
  ): AsyncIterable<IEncodedPacketChunk>;
}

/** Structural `VideoDecoder` port enforcing explicit `configure()`, `reset()`, and `close()`. */
export interface IVideoDecoderPort {
  readonly state: "unconfigured" | "configured" | "closed";
  readonly decodeQueueSize: number;
  configure(config: Record<string, unknown>): void;
  decode(chunk: IEncodedPacketChunk): void;
  flush(): Promise<void>;
  reset(): void;
  close(): void;
  addEventListener?(type: "dequeue", listener: () => void): void;
  removeEventListener?(type: "dequeue", listener: () => void): void;
}

/** Factory creating a fresh `IVideoDecoderPort` bound to synchronous `output`/`error` callbacks. */
export type VideoDecoderFactory = (callbacks: {
  readonly output: (frame: IDecodedFrameHandle) => void;
  readonly error: (error: unknown) => void;
}) => IVideoDecoderPort;

/** Live and cumulative handle-safety summary verified by 1,000-seek tests. */
export interface DpbAuditSummary {
  readonly openedFrames: number;
  readonly closedFrames: number;
  readonly leakedFrames: number;
  readonly maxConcurrentOpenFrames: number;
  readonly submitBeforeCloseViolations: number;
  readonly peakVramBytes: number;
  readonly allocatedTextures: number;
  readonly destroyedTextures: number;
  readonly liveTextures: number;
}

/** Hardware DPB handle lifecycle & GPU upload ordering auditor (`REQ-MED-03`, `REQ-PERF-05`). */
export interface IDpbHandleAuditor {
  onFrameOpen(frame: IDecodedFrameHandle): void;
  onExternalTextureImport(frame: IDecodedFrameHandle): void;
  onCommandEncode(frame: IDecodedFrameHandle): void;
  onQueueSubmit(frame: IDecodedFrameHandle): void;
  onFrameClose(frame: IDecodedFrameHandle): void;
  onTextureAllocate(byteSize: number): void;
  onTextureDestroy(byteSize: number): void;
  getSummary(): DpbAuditSummary;
}

/** Result of `SeekableVideoDecoderSession.seekAtFlicks()`. */
export type DecodeSeekResult =
  | {
      readonly status: "ready";
      readonly texture: IGpuTextureHandle;
      readonly cacheKey: TextureCacheKey;
      readonly matchedPtsFlicks: number;
      readonly cacheHit: boolean;
      readonly decodedPacketCount: number;
      readonly seekLatencyMs: number;
      release(): void;
    }
  | {
      readonly status: "aborted";
    };
