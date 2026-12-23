import type { TexturePixelFormat } from "../decode/types";
import { padRgbaRowsTo256 } from "./math-ref";
import { CAPTION_MTSDF_WGSL } from "./shaders";
import {
  type AtlasUploadSnapshot,
  CAPTION_HEADER_FLOATS,
  CAPTION_QUAD_BYTES,
  CAPTION_QUAD_FLOATS,
  CAPTION_UNIFORM_STRIDE_BYTES,
  type CaptionFrameInput,
  GPU_BUFFER_USAGE_COPY_DST,
  GPU_BUFFER_USAGE_UNIFORM,
  GPU_BUFFER_USAGE_VERTEX,
  GPU_SHADER_STAGE_FRAGMENT,
  GPU_SHADER_STAGE_VERTEX,
  GPU_TEX_USAGE_COPY_DST,
  GPU_TEX_USAGE_TEXTURE_BINDING,
  type ICompositorTextureHandle,
  type IGpuBufferHandle,
  type IGpuCompositorDevicePort,
  type IGpuCompositorRenderPassPort,
  type IGpuPipelineHandle,
  type IGpuResourceHandle,
  MAX_CAPTION_QUADS,
  MAX_CAPTIONS_PER_FRAME,
  PREMULTIPLIED_OVER_BLEND,
} from "./types";

const DEFAULT_FILL: readonly [number, number, number, number] = [1, 1, 1, 1];
const DEFAULT_ACTIVE: readonly [number, number, number, number] = [1, 0.9, 0.2, 1];
const DEFAULT_SPOKEN: readonly [number, number, number, number] = [0.75, 0.75, 0.75, 1];
const DEFAULT_OUTLINE: readonly [number, number, number, number] = [0, 0, 0, 1];
const FALLBACK_ATLAS_SIZE = 1;
const CAPTION_UNIFORM_BYTES = 20 * 4;

export interface ParsedCaptionHeader {
  readonly quadCount: number;
  readonly atlasDirtyRev: number;
  readonly atlasWidthPx: number;
  readonly atlasHeightPx: number;
}

/** Validates `T-009`'s locked `9 + 12 * N` flat `Float32Array` header and payload bounds. */
export function validateCaptionFlatBuffer(flatBuffer: Float32Array): ParsedCaptionHeader {
  if (flatBuffer.length < CAPTION_HEADER_FLOATS) {
    throw new RangeError(
      `Caption flat buffer too short: ${flatBuffer.length} < ${CAPTION_HEADER_FLOATS}.`,
    );
  }
  const quadCount = flatBuffer[0] ?? Number.NaN;
  if (!Number.isInteger(quadCount) || quadCount < 0 || quadCount > MAX_CAPTION_QUADS) {
    throw new RangeError(`Invalid caption quadCount: ${quadCount} (max ${MAX_CAPTION_QUADS}).`);
  }
  const expectedLen = CAPTION_HEADER_FLOATS + quadCount * CAPTION_QUAD_FLOATS;
  if (flatBuffer.length < expectedLen) {
    throw new RangeError(`Caption flat buffer truncated: ${flatBuffer.length} < ${expectedLen}.`);
  }
  return {
    quadCount,
    atlasDirtyRev: flatBuffer[6] ?? 0,
    atlasWidthPx: flatBuffer[7] ?? 0,
    atlasHeightPx: flatBuffer[8] ?? 0,
  };
}

/**
 * Lazy `crates/muejam-text` caption renderer (`REQ-MED-05`).
 * Uses explicit bind-group layouts (`hasDynamicOffset: true`), instance vertex layout,
 * premultiplied blending, per-frame uniform/instance cursors for safe multi-caption draws,
 * deferred atlas destruction until post-submit `endFrame()`, and `256`-byte row padding.
 */
export class CaptionRenderPass {
  private device: IGpuCompositorDevicePort;
  private readonly targetFormat: TexturePixelFormat;
  private uniformStride = CAPTION_UNIFORM_STRIDE_BYTES;

  private uniformBgl: IGpuResourceHandle | null = null;
  private atlasBgl: IGpuResourceHandle | null = null;
  private pipeline: IGpuPipelineHandle | null = null;
  private sampler: IGpuResourceHandle | null = null;
  private uniformBuffer: IGpuBufferHandle | null = null;
  private instanceBuffer: IGpuBufferHandle | null = null;
  private uniformBindGroup: IGpuResourceHandle | null = null;
  private atlasBindGroup: IGpuResourceHandle | null = null;

  private glyphTex: ICompositorTextureHandle | null = null;
  private emojiTex: ICompositorTextureHandle | null = null;
  private uploadedGlyphDirtyRev = -1;
  private uploadedEmojiDirtyRev = -1;
  private cachedBgGlyphTex: ICompositorTextureHandle | null = null;
  private cachedBgEmojiTex: ICompositorTextureHandle | null = null;

  private captionSlot = 0;
  private instanceCursorQuads = 0;
  private readonly deferredDestroyTextures: ICompositorTextureHandle[] = [];

  private readonly uniformStaging = new Float32Array(20);
  private rowScratch = new Uint8Array(0);

  public constructor(device: IGpuCompositorDevicePort, targetFormat: TexturePixelFormat) {
    this.device = device;
    this.targetFormat = targetFormat;
  }

  public getUploadedDirtyRevs(): {
    readonly glyphDirtyRev: number;
    readonly emojiDirtyRev: number;
  } {
    return {
      glyphDirtyRev: this.uploadedGlyphDirtyRev,
      emojiDirtyRev: this.uploadedEmojiDirtyRev,
    };
  }

  /** Resets per-frame dynamic uniform & instance cursors before drawing captions. */
  public beginFrame(): void {
    this.captionSlot = 0;
    this.instanceCursorQuads = 0;
  }

  /** Destroys superseded atlas textures strictly after `queue.submit()` completes. */
  public endFrame(): void {
    while (this.deferredDestroyTextures.length > 0) {
      this.deferredDestroyTextures.pop()?.destroy();
    }
  }

  public render(
    renderPass: IGpuCompositorRenderPassPort,
    input: CaptionFrameInput,
    canvasWidthPx: number,
    canvasHeightPx: number,
  ): number {
    const header = validateCaptionFlatBuffer(input.flatBuffer);
    if (header.quadCount === 0) return 0;
    if (this.captionSlot >= MAX_CAPTIONS_PER_FRAME) {
      throw new RangeError(
        `Caption count exceeds MAX_CAPTIONS_PER_FRAME (${MAX_CAPTIONS_PER_FRAME}).`,
      );
    }
    if (this.instanceCursorQuads + header.quadCount > MAX_CAPTION_QUADS) {
      throw new RangeError(`Total caption quads exceed MAX_CAPTION_QUADS (${MAX_CAPTION_QUADS}).`);
    }

    this.ensureResources();
    this.syncAtlas("glyph", input.glyphAtlas);
    this.syncAtlas("emoji", input.emojiAtlas);
    this.ensureAtlasBindGroup();

    const dynOffset = this.captionSlot * this.uniformStride;
    this.writeUniforms(input, canvasWidthPx, canvasHeightPx, dynOffset);

    const firstInstance = this.instanceCursorQuads;
    const floatCount = header.quadCount * CAPTION_QUAD_FLOATS;
    this.device.queue.writeBuffer(
      this.instanceBuffer as IGpuBufferHandle,
      firstInstance * CAPTION_QUAD_BYTES,
      input.flatBuffer,
      CAPTION_HEADER_FLOATS,
      floatCount,
    );

    renderPass.setPipeline(this.pipeline as IGpuPipelineHandle);
    renderPass.setBindGroup(0, this.uniformBindGroup as IGpuResourceHandle, [dynOffset]);
    renderPass.setBindGroup(1, this.atlasBindGroup as IGpuResourceHandle);
    renderPass.setVertexBuffer?.(0, this.instanceBuffer as IGpuBufferHandle);
    renderPass.draw(6, header.quadCount, 0, firstInstance);

    this.captionSlot += 1;
    this.instanceCursorQuads += header.quadCount;
    return header.quadCount;
  }

  public invalidateDeviceResources(): void {
    this.uniformBgl = null;
    this.atlasBgl = null;
    this.pipeline = null;
    this.sampler = null;
    this.uniformBuffer = null;
    this.instanceBuffer = null;
    this.uniformBindGroup = null;
    this.atlasBindGroup = null;
    this.glyphTex = null;
    this.emojiTex = null;
    this.cachedBgGlyphTex = null;
    this.cachedBgEmojiTex = null;
    this.uploadedGlyphDirtyRev = -1;
    this.uploadedEmojiDirtyRev = -1;
    this.captionSlot = 0;
    this.instanceCursorQuads = 0;
    this.deferredDestroyTextures.length = 0;
  }

  public rebindDevice(device: IGpuCompositorDevicePort): void {
    this.dispose();
    this.device = device;
  }

  public dispose(): void {
    this.endFrame();
    this.glyphTex?.destroy();
    this.emojiTex?.destroy();
    this.uniformBuffer?.destroy();
    this.instanceBuffer?.destroy();
    this.invalidateDeviceResources();
  }

  private ensureResources(): void {
    if (this.pipeline !== null) return;
    this.uniformStride = Math.max(
      CAPTION_UNIFORM_STRIDE_BYTES,
      this.device.limits?.minUniformBufferOffsetAlignment ?? CAPTION_UNIFORM_STRIDE_BYTES,
    );
    this.uniformBgl = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPU_SHADER_STAGE_VERTEX | GPU_SHADER_STAGE_FRAGMENT,
          buffer: {
            type: "uniform",
            hasDynamicOffset: true,
            minBindingSize: CAPTION_UNIFORM_BYTES,
          },
        },
      ],
    });
    this.atlasBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPU_SHADER_STAGE_FRAGMENT, sampler: { type: "filtering" } },
        {
          binding: 1,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" },
        },
        {
          binding: 2,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" },
        },
      ],
    });

    const module = this.device.createShaderModule({ code: CAPTION_MTSDF_WGSL });
    this.sampler = this.device.createSampler({ magFilter: "linear", minFilter: "linear" });
    this.pipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({
        bindGroupLayouts: [this.uniformBgl, this.atlasBgl],
      }),
      vertex: {
        module,
        entryPoint: "vsMain",
        buffers: [
          {
            arrayStride: CAPTION_QUAD_BYTES,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x4" },
              { shaderLocation: 1, offset: 16, format: "float32x4" },
              { shaderLocation: 2, offset: 32, format: "float32x4" },
            ],
          },
        ],
      },
      fragment: {
        module,
        entryPoint: "fsMain",
        targets: [{ format: this.targetFormat, blend: PREMULTIPLIED_OVER_BLEND }],
      },
    }) as IGpuPipelineHandle;
    this.uniformBuffer = this.device.createBuffer({
      size: MAX_CAPTIONS_PER_FRAME * this.uniformStride,
      usage: GPU_BUFFER_USAGE_UNIFORM | GPU_BUFFER_USAGE_COPY_DST,
    });
    this.instanceBuffer = this.device.createBuffer({
      size: MAX_CAPTION_QUADS * CAPTION_QUAD_BYTES,
      usage: GPU_BUFFER_USAGE_VERTEX | GPU_BUFFER_USAGE_COPY_DST,
    });
    this.uniformBindGroup = this.device.createBindGroup({
      layout: this.uniformBgl,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.uniformBuffer, size: CAPTION_UNIFORM_BYTES },
        },
      ],
    });
    const usage = GPU_TEX_USAGE_COPY_DST | GPU_TEX_USAGE_TEXTURE_BINDING;
    this.glyphTex = this.device.createTexture({
      size: { width: FALLBACK_ATLAS_SIZE, height: FALLBACK_ATLAS_SIZE },
      format: "rgba8unorm",
      usage,
    });
    this.emojiTex = this.device.createTexture({
      size: { width: FALLBACK_ATLAS_SIZE, height: FALLBACK_ATLAS_SIZE },
      format: "rgba8unorm",
      usage,
    });
  }

  private ensureAtlasTexture(
    kind: "glyph" | "emoji",
    widthPx: number,
    heightPx: number,
  ): ICompositorTextureHandle {
    const existing = kind === "glyph" ? this.glyphTex : this.emojiTex;
    if (existing !== null && existing.width === widthPx && existing.height === heightPx) {
      return existing;
    }
    if (existing !== null) {
      this.deferredDestroyTextures.push(existing);
    }
    const tex = this.device.createTexture({
      size: { width: widthPx, height: heightPx },
      format: "rgba8unorm",
      usage: GPU_TEX_USAGE_COPY_DST | GPU_TEX_USAGE_TEXTURE_BINDING,
    });
    if (kind === "glyph") this.glyphTex = tex;
    else this.emojiTex = tex;
    return tex;
  }

  private ensureRowScratch(widthPx: number, heightPx: number): void {
    const rowBytes = widthPx * 4;
    if (heightPx <= 1 || rowBytes % 256 === 0) return;
    const alignedBytes = Math.ceil(rowBytes / 256) * 256 * heightPx;
    if (this.rowScratch.byteLength < alignedBytes) {
      this.rowScratch = new Uint8Array(alignedBytes);
    }
  }

  private syncAtlas(kind: "glyph" | "emoji", snapshot: AtlasUploadSnapshot | undefined): void {
    if (snapshot === undefined) return;
    const prevRev = kind === "glyph" ? this.uploadedGlyphDirtyRev : this.uploadedEmojiDirtyRev;
    if (snapshot.dirtyRev === prevRev) return;

    const tex = this.ensureAtlasTexture(kind, snapshot.widthPx, snapshot.heightPx);
    this.ensureRowScratch(snapshot.widthPx, snapshot.heightPx);
    const padded = padRgbaRowsTo256(
      snapshot.rgba,
      snapshot.widthPx,
      snapshot.heightPx,
      this.rowScratch,
    );
    this.device.queue.writeTexture(
      { texture: tex },
      padded.data,
      { bytesPerRow: padded.bytesPerRow, rowsPerImage: snapshot.heightPx },
      { width: snapshot.widthPx, height: snapshot.heightPx },
    );
    if (kind === "glyph") this.uploadedGlyphDirtyRev = snapshot.dirtyRev;
    else this.uploadedEmojiDirtyRev = snapshot.dirtyRev;
  }

  private ensureAtlasBindGroup(): void {
    if (
      this.atlasBindGroup !== null &&
      this.cachedBgGlyphTex === this.glyphTex &&
      this.cachedBgEmojiTex === this.emojiTex
    ) {
      return;
    }
    this.atlasBindGroup = this.device.createBindGroup({
      layout: this.atlasBgl as IGpuResourceHandle,
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: (this.glyphTex as ICompositorTextureHandle).createView() },
        { binding: 2, resource: (this.emojiTex as ICompositorTextureHandle).createView() },
      ],
    });
    this.cachedBgGlyphTex = this.glyphTex;
    this.cachedBgEmojiTex = this.emojiTex;
  }

  private writeUniforms(
    input: CaptionFrameInput,
    canvasW: number,
    canvasH: number,
    dynOffset: number,
  ): void {
    const u = this.uniformStaging;
    u[0] = canvasW;
    u[1] = canvasH;
    u[2] = Math.max(0, input.outlineWidthPx ?? 0);
    u[3] = 0;
    u.set(input.fillColorRgba ?? DEFAULT_FILL, 4);
    u.set(input.activeColorRgba ?? DEFAULT_ACTIVE, 8);
    u.set(input.spokenColorRgba ?? DEFAULT_SPOKEN, 12);
    u.set(input.outlineColorRgba ?? DEFAULT_OUTLINE, 16);
    this.device.queue.writeBuffer(this.uniformBuffer as IGpuBufferHandle, dynOffset, u);
  }
}
