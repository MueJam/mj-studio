import { CaptionRenderPass } from "./caption-pass";
import { JfaMaskFeatherPass } from "./jfa-pass";
import {
  computeEq2UnitQuadToNdcInto,
  isUnitQuadVisibleOnCanvas,
  packLayerUniformInto,
  resolveColorMode,
} from "./math-ref";
import { LAYER_COMPOSITE_WGSL } from "./shaders";
import {
  CompositorDeviceLostError,
  CompositorDisposedError,
  type CompositorOptions,
  type CompositorState,
  type CompositorStats,
  type FrameRenderRequest,
  GPU_BUFFER_USAGE_COPY_DST,
  GPU_BUFFER_USAGE_UNIFORM,
  GPU_SHADER_STAGE_FRAGMENT,
  GPU_SHADER_STAGE_VERTEX,
  GPU_TEX_USAGE_COPY_DST,
  GPU_TEX_USAGE_TEXTURE_BINDING,
  type ICompositorTextureHandle,
  type IGpuBufferHandle,
  type IGpuCompositorDevicePort,
  type IGpuDeviceLostInfo,
  type IGpuPipelineHandle,
  type IGpuResourceHandle,
  type IGpuTextureHandle,
  LAYER_UNIFORM_STRIDE_BYTES,
  LAYER_UNIFORM_USED_FLOATS,
  type LayerRenderInput,
  MAX_CACHED_BIND_GROUPS,
  MAX_LAYERS_PER_FRAME,
  PREMULTIPLIED_OVER_BLEND,
} from "./types";

const FULL_OPAQUE_WHITE = new Uint8Array([255, 255, 255, 255]);
const LAYER_UNIFORM_BYTES = LAYER_UNIFORM_USED_FLOATS * 4;

/**
 * WebGPU WGSL frame compositor (`T-014`: `Eq. 2` affine, optional BT.2100 HDR toggle,
 * exact `rgba16uint` `JFA+1` masks interleaved per layer, lazy `muejam-text` captions,
 * and generation-guarded `device.lost` recovery).
 */
export class WebGpuCompositor {
  private device: IGpuCompositorDevicePort;
  private readonly targetFormat: CompositorOptions["targetFormat"];
  private readonly onDeviceLostCallback: CompositorOptions["onDeviceLost"];
  private hdrToneMapEnabled: boolean;
  private state: CompositorState = "ready";
  private deviceGeneration = 1;
  private recoveryPromise: Promise<void> | null = null;
  private uniformStride = LAYER_UNIFORM_STRIDE_BYTES;

  private uniformBgl: IGpuResourceHandle | null = null;
  private textureBgl: IGpuResourceHandle | null = null;
  private pipeline: IGpuPipelineHandle | null = null;
  private sampler: IGpuResourceHandle | null = null;
  private layerUniformBuffer: IGpuBufferHandle | null = null;
  private uniformBindGroup: IGpuResourceHandle | null = null;
  private dummyMaskTex: ICompositorTextureHandle | null = null;
  private readonly layerUniformStaging = new Float32Array(LAYER_UNIFORM_USED_FLOATS);
  private readonly matrixScratch = new Float32Array(12);

  private readonly texIds = new WeakMap<object, number>();
  private nextTexId = 1;
  private readonly bindGroupCache = new Map<string, IGpuResourceHandle>();

  private readonly jfaPass: JfaMaskFeatherPass;
  private readonly captionPass: CaptionRenderPass;

  private framesRendered = 0;
  private lastLayerDrawCount = 0;
  private lastCulledLayerCount = 0;
  private lastJfaPassCount = 0;
  private lastCaptionQuadCount = 0;

  public constructor(device: IGpuCompositorDevicePort, options: CompositorOptions) {
    this.device = device;
    this.targetFormat = options.targetFormat;
    this.hdrToneMapEnabled = options.hdrToneMapEnabled ?? true;
    this.onDeviceLostCallback = options.onDeviceLost;
    this.jfaPass = new JfaMaskFeatherPass(device);
    this.captionPass = new CaptionRenderPass(device, options.targetFormat);
    this.attachLostListener(device, this.deviceGeneration);
  }

  public setHdrToneMapEnabled(enabled: boolean): void {
    this.hdrToneMapEnabled = enabled;
  }

  public getStats(): CompositorStats {
    const atlasRevs = this.captionPass.getUploadedDirtyRevs();
    return {
      state: this.state,
      deviceGeneration: this.deviceGeneration,
      hdrToneMapEnabled: this.hdrToneMapEnabled,
      framesRendered: this.framesRendered,
      lastLayerDrawCount: this.lastLayerDrawCount,
      lastCulledLayerCount: this.lastCulledLayerCount,
      lastJfaPassCount: this.lastJfaPassCount,
      lastCaptionQuadCount: this.lastCaptionQuadCount,
      cachedBindGroupCount: this.bindGroupCache.size,
      uploadedGlyphDirtyRev: atlasRevs.glyphDirtyRev,
      uploadedEmojiDirtyRev: atlasRevs.emojiDirtyRev,
    };
  }

  public renderFrame(request: FrameRenderRequest): void {
    if (this.state === "disposed") throw new CompositorDisposedError();
    if (this.state === "lost") throw new CompositorDeviceLostError();

    this.ensureResources();
    this.captionPass.beginFrame();

    const targetView = request.targetTexture.createView();
    const clear = request.clearColorRgba ?? [0, 0, 0, 1];
    const stats = { drawCount: 0, culled: 0, jfaPasses: 0, cleared: false };

    const limit = Math.min(request.layers.length, MAX_LAYERS_PER_FRAME);
    for (let i = 0; i < limit; i += 1) {
      const layer = request.layers[i];
      if (layer === undefined) continue;
      this.renderSingleLayer(layer, targetView, clear, request, stats);
    }

    const enc = this.device.createCommandEncoder();
    const rp = enc.beginRenderPass({
      colorAttachments: [
        {
          view: targetView,
          loadOp: stats.cleared ? "load" : "clear",
          storeOp: "store",
          clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
        },
      ],
    });
    const captionQuads = this.drawCaptions(rp, request);
    rp.end();
    this.device.queue.submit([enc.finish()]);
    this.captionPass.endFrame();

    this.framesRendered += 1;
    this.lastLayerDrawCount = stats.drawCount;
    this.lastCulledLayerCount = stats.culled;
    this.lastJfaPassCount = stats.jfaPasses;
    this.lastCaptionQuadCount = captionQuads;
  }

  /** Single-flight recovery rebuilding all GPU resources cleanly on a replacement device. */
  public async recover(nextDevice: IGpuCompositorDevicePort): Promise<void> {
    if (this.state === "disposed") throw new CompositorDisposedError();
    if (this.recoveryPromise !== null) return this.recoveryPromise;

    this.recoveryPromise = Promise.resolve().then(() => {
      if (this.state === "disposed") return;
      this.dropAllGpuResources();
      this.device = nextDevice;
      this.deviceGeneration += 1;
      this.jfaPass.rebindDevice(nextDevice);
      this.captionPass.rebindDevice(nextDevice);
      this.attachLostListener(nextDevice, this.deviceGeneration);
      this.state = "ready";
      this.ensureResources();
    });

    try {
      await this.recoveryPromise;
    } finally {
      this.recoveryPromise = null;
    }
  }

  public dispose(): void {
    if (this.state === "disposed") return;
    this.state = "disposed";
    this.dropAllGpuResources();
    this.jfaPass.dispose();
    this.captionPass.dispose();
  }

  private renderSingleLayer(
    layer: LayerRenderInput,
    targetView: unknown,
    clear: readonly [number, number, number, number],
    request: FrameRenderRequest,
    stats: { drawCount: number; culled: number; jfaPasses: number; cleared: boolean },
  ): void {
    if (layer.visible === false || layer.opacity <= 0) {
      stats.culled += 1;
      return;
    }
    const mat = this.resolveLayerMatrix(layer, request.canvasWidthPx, request.canvasHeightPx);
    if (!isUnitQuadVisibleOnCanvas(mat)) {
      stats.culled += 1;
      return;
    }
    // Run JFA+1 immediately before this layer's submitted draw so multi-mask frames never overwrite or use-after-destroy.
    const maskRes = layer.mask !== undefined ? this.jfaPass.execute(layer.mask) : null;
    if (maskRes !== null) stats.jfaPasses += maskRes.passCount;
    const maskTex = maskRes?.outputTexture ?? (this.dummyMaskTex as ICompositorTextureHandle);
    const dynOffset = stats.drawCount * this.uniformStride;
    packLayerUniformInto(
      this.layerUniformStaging,
      0,
      mat,
      layer.opacity,
      resolveColorMode(layer.color, this.hdrToneMapEnabled),
      layer.color?.toneMapper,
      maskRes !== null,
      layer.color?.exposureScale ?? 1,
      this.targetFormat === "rgba8unorm",
      layer.color?.isPremultiplied ?? false,
    );
    this.device.queue.writeBuffer(
      this.layerUniformBuffer as IGpuBufferHandle,
      dynOffset,
      this.layerUniformStaging,
    );
    const bg = this.getOrCreateLayerBindGroup(layer.texture, maskTex);
    const enc = this.device.createCommandEncoder();
    const rp = enc.beginRenderPass({
      colorAttachments: [
        {
          view: targetView,
          loadOp: stats.cleared ? "load" : "clear",
          storeOp: "store",
          clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
        },
      ],
    });
    rp.setPipeline(this.pipeline as IGpuPipelineHandle);
    rp.setBindGroup(0, this.uniformBindGroup as IGpuResourceHandle, [dynOffset]);
    rp.setBindGroup(1, bg);
    rp.draw(6);
    rp.end();
    this.device.queue.submit([enc.finish()]);
    stats.cleared = true;
    stats.drawCount += 1;
  }

  private attachLostListener(device: IGpuCompositorDevicePort, generation: number): void {
    if (device.lost === undefined) return;
    void device.lost.then((info) => {
      if (this.state === "disposed" || generation !== this.deviceGeneration) return;
      this.state = "lost";
      this.dropAllGpuResources();
      this.jfaPass.invalidateDeviceResources();
      this.captionPass.invalidateDeviceResources();
      this.onDeviceLostCallback?.(info);
    });
  }

  private dropAllGpuResources(): void {
    this.layerUniformBuffer?.destroy();
    this.dummyMaskTex?.destroy();
    this.uniformBgl = null;
    this.textureBgl = null;
    this.pipeline = null;
    this.sampler = null;
    this.layerUniformBuffer = null;
    this.uniformBindGroup = null;
    this.dummyMaskTex = null;
    this.bindGroupCache.clear();
  }

  private ensureResources(): void {
    if (this.pipeline !== null) return;
    this.uniformStride = Math.max(
      LAYER_UNIFORM_STRIDE_BYTES,
      this.device.limits?.minUniformBufferOffsetAlignment ?? LAYER_UNIFORM_STRIDE_BYTES,
    );
    this.uniformBgl = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPU_SHADER_STAGE_VERTEX | GPU_SHADER_STAGE_FRAGMENT,
          buffer: {
            type: "uniform",
            hasDynamicOffset: true,
            minBindingSize: LAYER_UNIFORM_BYTES,
          },
        },
      ],
    });
    this.textureBgl = this.device.createBindGroupLayout({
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

    const shader = this.device.createShaderModule({ code: LAYER_COMPOSITE_WGSL });
    this.sampler = this.device.createSampler({ magFilter: "linear", minFilter: "linear" });
    this.pipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({
        bindGroupLayouts: [this.uniformBgl, this.textureBgl],
      }),
      vertex: { module: shader, entryPoint: "vsMain" },
      fragment: {
        module: shader,
        entryPoint: "fsMain",
        targets: [{ format: this.targetFormat, blend: PREMULTIPLIED_OVER_BLEND }],
      },
    }) as IGpuPipelineHandle;
    this.layerUniformBuffer = this.device.createBuffer({
      size: MAX_LAYERS_PER_FRAME * this.uniformStride,
      usage: GPU_BUFFER_USAGE_UNIFORM | GPU_BUFFER_USAGE_COPY_DST,
    });
    this.uniformBindGroup = this.device.createBindGroup({
      layout: this.uniformBgl,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.layerUniformBuffer, size: LAYER_UNIFORM_BYTES },
        },
      ],
    });
    this.dummyMaskTex = this.device.createTexture({
      size: { width: 1, height: 1 },
      format: "rgba8unorm",
      usage: GPU_TEX_USAGE_COPY_DST | GPU_TEX_USAGE_TEXTURE_BINDING,
    });
    this.device.queue.writeTexture(
      { texture: this.dummyMaskTex },
      FULL_OPAQUE_WHITE,
      { bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1 },
    );
  }

  private resolveLayerMatrix(
    layer: LayerRenderInput,
    canvasW: number,
    canvasH: number,
  ): ArrayLike<number> {
    if (layer.unitQuadToNdc !== undefined) return layer.unitQuadToNdc;
    if (layer.transform !== undefined) {
      return computeEq2UnitQuadToNdcInto(this.matrixScratch, canvasW, canvasH, layer.transform);
    }
    throw new RangeError(`Layer "${layer.layerId}" requires unitQuadToNdc or transform.`);
  }

  private getTextureId(tex: object): number {
    const existing = this.texIds.get(tex);
    if (existing !== undefined) return existing;
    const id = this.nextTexId;
    this.nextTexId += 1;
    this.texIds.set(tex, id);
    return id;
  }

  private getOrCreateLayerBindGroup(
    srcTex: IGpuTextureHandle | ICompositorTextureHandle,
    maskTex: IGpuTextureHandle | ICompositorTextureHandle,
  ): IGpuResourceHandle {
    const key = `${this.getTextureId(srcTex)}:${this.getTextureId(maskTex)}`;
    const cached = this.bindGroupCache.get(key);
    if (cached !== undefined) return cached;
    if (this.bindGroupCache.size >= MAX_CACHED_BIND_GROUPS) {
      const oldestKey = this.bindGroupCache.keys().next().value;
      if (oldestKey !== undefined) this.bindGroupCache.delete(oldestKey);
    }
    const bg = this.device.createBindGroup({
      layout: this.textureBgl as IGpuResourceHandle,
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: srcTex.createView() },
        { binding: 2, resource: maskTex.createView() },
      ],
    });
    this.bindGroupCache.set(key, bg);
    return bg;
  }

  private drawCaptions(
    rp: ReturnType<ReturnType<IGpuCompositorDevicePort["createCommandEncoder"]>["beginRenderPass"]>,
    request: FrameRenderRequest,
  ): number {
    if (request.captions === undefined || request.captions.length === 0) return 0;
    let total = 0;
    for (const caption of request.captions) {
      total += this.captionPass.render(rp, caption, request.canvasWidthPx, request.canvasHeightPx);
    }
    return total;
  }
}

export type { IGpuDeviceLostInfo };
