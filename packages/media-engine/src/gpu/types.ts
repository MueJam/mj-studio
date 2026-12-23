import type {
  IGpuDevicePort,
  IGpuResourceHandle,
  IGpuTextureHandle,
  TexturePixelFormat,
} from "../decode/types";

export type { IGpuResourceHandle, IGpuTextureHandle };

/** Hard Power-of-10 bounds for compositor uniform/instance buffers and caches. */
export const MAX_LAYERS_PER_FRAME = 64;
export const MAX_CAPTIONS_PER_FRAME = 16;
export const MAX_CAPTION_QUADS = 2_048;
export const MAX_FEATHER_RADIUS_PX = 512;
export const MAX_CACHED_BIND_GROUPS = 256;

/** Exact WebGPU dynamic uniform buffer alignment and slot size (bytes). */
export const LAYER_UNIFORM_STRIDE_BYTES = 256;
export const LAYER_UNIFORM_USED_FLOATS = 20;
export const CAPTION_UNIFORM_STRIDE_BYTES = 256;
export const CAPTION_HEADER_FLOATS = 9;
export const CAPTION_QUAD_FLOATS = 12;
export const CAPTION_QUAD_BYTES = CAPTION_QUAD_FLOATS * 4;
export const TEXTURE_ROW_ALIGNMENT_BYTES = 256;

/** WebGPU buffer/texture usage bitflags (matches standard `GPUBufferUsage` / `GPUTextureUsage`). */
export const GPU_BUFFER_USAGE_UNIFORM = 0x0040;
export const GPU_BUFFER_USAGE_VERTEX = 0x0020;
export const GPU_BUFFER_USAGE_COPY_DST = 0x0008;
export const GPU_TEX_USAGE_COPY_DST = 0x02;
export const GPU_TEX_USAGE_TEXTURE_BINDING = 0x04;
export const GPU_TEX_USAGE_RENDER_ATTACHMENT = 0x10;

/** Core WebGPU texture formats used across SDR, HDR, and exact integer JFA+1 ping-pong. */
export type CompositorTextureFormat = TexturePixelFormat | "rgba16uint";

/** HDR transfer characteristics (`REQ-MED-04`, `SRS §3.3`). */
export type HdrTransferKind = "sdr" | "pq" | "hlg" | "linear-bt2020";

/** Filmic tone-mapping operator applied when HDR tone-mapping is enabled. */
export type ToneMapperKind = "aces" | "hable";

/** Numeric `colorMode` uniform value synced identically with `LAYER_COMPOSITE_WGSL`. */
export const COLOR_MODE_SDR = 0;
export const COLOR_MODE_PQ = 1;
export const COLOR_MODE_HLG = 2;
export const COLOR_MODE_LINEAR_BT2020 = 3;

/** Numeric `toneMapper` uniform value synced identically with `LAYER_COMPOSITE_WGSL`. */
export const TONE_MAPPER_ACES = 0;
export const TONE_MAPPER_HABLE = 1;

/** Lifecycle state for `WebGpuCompositor` (`REQ-MED-08`). */
export type CompositorState = "ready" | "lost" | "disposed";

/** WebGPU shader-stage visibility bitflags (`GPUShaderStage`). */
export const GPU_SHADER_STAGE_VERTEX = 0x1;
export const GPU_SHADER_STAGE_FRAGMENT = 0x2;

/** Standard premultiplied source-over blend state (`GPUBlendState`). */
export const PREMULTIPLIED_OVER_BLEND = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
} as const;

/** Minimal structural `GPUBuffer` handle managed by the compositor. */
export interface IGpuBufferHandle {
  readonly size: number;
  readonly usage: number;
  destroy(): void;
}

/** Minimal structural `GPUDeviceLostInfo` payload. */
export interface IGpuDeviceLostInfo {
  readonly reason?: "unknown" | "destroyed" | string;
  readonly message: string;
}

/** Minimal structural `GPUComputePipeline` handle for compute shaders if used. */
export type IGpuPipelineHandle = IGpuResourceHandle & {
  getBindGroupLayout?(index: number): unknown;
};

/** Extended `GPUTexture` descriptor allowing exact `rgba16uint` JFA+1 ping-pong textures. */
export interface CompositorTextureDescriptor {
  readonly size: { readonly width: number; readonly height: number };
  readonly format: CompositorTextureFormat;
  readonly usage: number;
}

/** Extended `IGpuTextureHandle` supporting `rgba16uint` alongside SDR/HDR render formats. */
export interface ICompositorTextureHandle {
  readonly width: number;
  readonly height: number;
  readonly format: CompositorTextureFormat;
  createView(): unknown;
  destroy(): void;
}

/** Extended render pass supporting dynamic uniform offsets and instanced caption draws. */
export interface IGpuCompositorRenderPassPort {
  setPipeline(pipeline: IGpuResourceHandle): void;
  setBindGroup(
    index: number,
    bindGroup: IGpuResourceHandle,
    dynamicOffsets?: readonly number[],
  ): void;
  setVertexBuffer?(slot: number, buffer: IGpuBufferHandle): void;
  draw(
    vertexCount: number,
    instanceCount?: number,
    firstVertex?: number,
    firstInstance?: number,
  ): void;
  end(): void;
}

/** Extended command encoder accepting compositor target texture views. */
export interface IGpuCompositorCommandEncoderPort {
  beginRenderPass(descriptor: {
    readonly colorAttachments: ReadonlyArray<{
      readonly view: unknown;
      readonly loadOp: "clear" | "load";
      readonly storeOp: "store";
      readonly clearValue?: {
        readonly r: number;
        readonly g: number;
        readonly b: number;
        readonly a: number;
      };
    }>;
  }): IGpuCompositorRenderPassPort;
  finish(): IGpuResourceHandle;
}

/** Explicit bind-group layout descriptor (`hasDynamicOffset` required by WebGPU for dynamic offsets). */
export interface CompositorBindGroupLayoutEntry {
  readonly binding: number;
  readonly visibility: number;
  readonly buffer?: {
    readonly type: "uniform";
    readonly hasDynamicOffset?: boolean;
    readonly minBindingSize?: number;
  };
  readonly sampler?: { readonly type: "filtering" | "non-filtering" };
  readonly texture?: {
    readonly sampleType: "float" | "unfilterable-float" | "uint";
    readonly viewDimension?: "2d";
  };
}

/**
 * Extended WebGPU device port keeping `T-013`'s `IGpuDevicePort` 100% untouched.
 * Supports uniform/instance buffers, `queue.writeBuffer`, `queue.writeTexture`,
 * `rgba16uint` JFA+1 ping-pong textures, and `device.lost` recovery.
 */
export interface IGpuCompositorDevicePort
  extends Omit<IGpuDevicePort, "createTexture" | "createCommandEncoder" | "queue"> {
  readonly limits?: {
    readonly maxTextureDimension2D?: number;
    readonly minUniformBufferOffsetAlignment?: number;
  };
  readonly lost?: Promise<IGpuDeviceLostInfo>;
  createTexture(descriptor: CompositorTextureDescriptor): ICompositorTextureHandle;
  createBuffer(descriptor: { readonly size: number; readonly usage: number }): IGpuBufferHandle;
  createBindGroupLayout(descriptor: {
    readonly entries: readonly CompositorBindGroupLayoutEntry[];
  }): IGpuResourceHandle;
  createPipelineLayout(descriptor: {
    readonly bindGroupLayouts: readonly IGpuResourceHandle[];
  }): IGpuResourceHandle;
  createCommandEncoder(): IGpuCompositorCommandEncoderPort;
  readonly queue: {
    submit(commandBuffers: readonly IGpuResourceHandle[]): void;
    writeBuffer(
      buffer: IGpuBufferHandle,
      bufferOffset: number,
      data: ArrayBufferView,
      dataOffset?: number,
      size?: number,
    ): void;
    writeTexture(
      destination: { readonly texture: ICompositorTextureHandle },
      data: ArrayBufferView,
      dataLayout: { readonly bytesPerRow: number; readonly rowsPerImage?: number },
      size: { readonly width: number; readonly height: number },
    ): void;
  };
}

/** Input spatial transform matching `T-007` Eq. (2) normalized coordinates (`+x` right, `+y` down, CW `+theta`). */
export interface Eq2TransformInput {
  readonly masterWidthPx: number;
  readonly masterHeightPx: number;
  readonly positionXNorm: number;
  readonly positionYNorm: number;
  readonly anchorXNorm: number;
  readonly anchorYNorm: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly rotationRad: number;
  readonly fitMode: "contain" | "cover" | "native";
}

/** Per-layer HDR / tone-mapping specification (`REQ-MED-04`). */
export interface HdrColorSpec {
  readonly transfer: HdrTransferKind;
  readonly toneMapper?: ToneMapperKind;
  readonly exposureScale?: number;
  readonly isPremultiplied?: boolean;
}

/** Optional mask texture feathered with exact `rgba16uint` `JFA+1`. */
export interface MaskInput {
  readonly texture: IGpuTextureHandle | ICompositorTextureHandle;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly featherRadiusPx: number;
}

/** Single visual layer submitted to `WebGpuCompositor.renderFrame()`. */
export interface LayerRenderInput {
  readonly layerId: string;
  readonly texture: IGpuTextureHandle | ICompositorTextureHandle;
  /** Pre-computed column-major padded `[f32; 12]` matrix from `T-007` `try_to_wgsl_padded_f32()`. */
  readonly unitQuadToNdc?: ArrayLike<number>;
  /** Optional fallback transform evaluated in TS when `unitQuadToNdc` is not pre-computed. */
  readonly transform?: Eq2TransformInput;
  readonly opacity: number;
  readonly color?: HdrColorSpec;
  readonly mask?: MaskInput;
  readonly visible?: boolean;
}

/** Lazy `RGBA8` atlas snapshot produced by `crates/muejam-text` (`T-009`). */
export interface AtlasUploadSnapshot {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly dirtyRev: number;
  readonly rgba: Uint8Array;
}

/** Optional caption block rendered from `T-009`'s locked `9 + 12 * N` flat `Float32Array` ABI. */
export interface CaptionFrameInput {
  readonly flatBuffer: Float32Array;
  readonly glyphAtlas?: AtlasUploadSnapshot;
  readonly emojiAtlas?: AtlasUploadSnapshot;
  /** Optional Euclidean SDF outline width in px (`<= 0` disables outline blending completely). */
  readonly outlineWidthPx?: number;
  readonly fillColorRgba?: readonly [number, number, number, number];
  readonly activeColorRgba?: readonly [number, number, number, number];
  readonly spokenColorRgba?: readonly [number, number, number, number];
  readonly outlineColorRgba?: readonly [number, number, number, number];
}

/** Complete frame specification submitted to `WebGpuCompositor.renderFrame()`. */
export interface FrameRenderRequest {
  readonly targetTexture: IGpuTextureHandle | ICompositorTextureHandle;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly layers: readonly LayerRenderInput[];
  readonly captions?: readonly CaptionFrameInput[];
  readonly clearColorRgba?: readonly [number, number, number, number];
}

/** Configuration options for constructing `WebGpuCompositor`. */
export interface CompositorOptions {
  readonly targetFormat: TexturePixelFormat;
  readonly hdrToneMapEnabled?: boolean;
  readonly onDeviceLost?: (info: IGpuDeviceLostInfo) => void;
}

/** Live counters exposed for zero-alloc and recovery verification. */
export interface CompositorStats {
  readonly state: CompositorState;
  readonly deviceGeneration: number;
  readonly hdrToneMapEnabled: boolean;
  readonly framesRendered: number;
  readonly lastLayerDrawCount: number;
  readonly lastCulledLayerCount: number;
  readonly lastJfaPassCount: number;
  readonly lastCaptionQuadCount: number;
  readonly cachedBindGroupCount: number;
  readonly uploadedGlyphDirtyRev: number;
  readonly uploadedEmojiDirtyRev: number;
}

/** Error raised when rendering on a disposed compositor. */
export class CompositorDisposedError extends Error {
  public constructor() {
    super("WebGpuCompositor has been disposed.");
    this.name = "CompositorDisposedError";
  }
}

/** Error raised when rendering while the GPU device is lost and unrecovered. */
export class CompositorDeviceLostError extends Error {
  public constructor() {
    super("WebGpuCompositor cannot render while GPU device is lost.");
    this.name = "CompositorDeviceLostError";
  }
}
