import { computeJfaPlusOneSteps } from "./math-ref";
import { JFA_RESOLVE_WGSL, JFA_SEED_WGSL, JFA_STEP_WGSL } from "./shaders";
import {
  GPU_BUFFER_USAGE_COPY_DST,
  GPU_BUFFER_USAGE_UNIFORM,
  GPU_SHADER_STAGE_FRAGMENT,
  GPU_TEX_USAGE_RENDER_ATTACHMENT,
  GPU_TEX_USAGE_TEXTURE_BINDING,
  type ICompositorTextureHandle,
  type IGpuBufferHandle,
  type IGpuCompositorDevicePort,
  type IGpuPipelineHandle,
  type IGpuResourceHandle,
  type IGpuTextureHandle,
  LAYER_UNIFORM_STRIDE_BYTES,
  type MaskInput,
} from "./types";

const MAX_JFA_STEPS = 16; // Supports up to MAX_FEATHER_RADIUS_PX = 512 (11 steps max: [512..1, 1]).

export interface JfaExecuteResult {
  readonly outputTexture: IGpuTextureHandle | ICompositorTextureHandle;
  readonly passCount: number;
}

/**
 * Reusable exact-integer `rgba16uint` `JFA+1` mask feathering pass (`REQ-MED-04`).
 * Uses explicit bind-group layouts (`hasDynamicOffset: true` on step uniforms), honors
 * `limits.minUniformBufferOffsetAlignment`, and allocates a fresh output mask texture
 * object on resize so `WeakMap`-keyed Bind Group 1 caches never hit destroyed handles.
 */
export class JfaMaskFeatherPass {
  private device: IGpuCompositorDevicePort;
  private uniformStride = LAYER_UNIFORM_STRIDE_BYTES;

  private seedBgl: IGpuResourceHandle | null = null;
  private stepBgl: IGpuResourceHandle | null = null;
  private resolveBgl: IGpuResourceHandle | null = null;
  private seedPipeline: IGpuPipelineHandle | null = null;
  private stepPipeline: IGpuPipelineHandle | null = null;
  private resolvePipeline: IGpuPipelineHandle | null = null;
  private stepUniformBuffer: IGpuBufferHandle | null = null;
  private resolveUniformBuffer: IGpuBufferHandle | null = null;
  private readonly stepUniformStaging = new Uint32Array(4);
  private readonly resolveUniformStaging = new Float32Array(4);

  private pingTex: ICompositorTextureHandle | null = null;
  private pongTex: ICompositorTextureHandle | null = null;
  private outputTex: ICompositorTextureHandle | null = null;
  private allocatedW = 0;
  private allocatedH = 0;

  private seedBg: IGpuResourceHandle | null = null;
  private cachedSeedSrc: object | null = null;
  private stepBgPingToPong: IGpuResourceHandle | null = null;
  private stepBgPongToPing: IGpuResourceHandle | null = null;
  private resolveBgFromPing: IGpuResourceHandle | null = null;
  private resolveBgFromPong: IGpuResourceHandle | null = null;
  private cachedResolveSrc: object | null = null;

  public constructor(device: IGpuCompositorDevicePort) {
    this.device = device;
  }

  public execute(mask: MaskInput): JfaExecuteResult {
    const steps = computeJfaPlusOneSteps(mask.featherRadiusPx);
    if (steps.length === 0) {
      return { outputTexture: mask.texture, passCount: 0 };
    }
    const maxDim = this.device.limits?.maxTextureDimension2D ?? 8_192;
    const width = Math.min(maxDim, Math.max(1, Math.trunc(mask.widthPx)));
    const height = Math.min(maxDim, Math.max(1, Math.trunc(mask.heightPx)));
    this.ensurePipelines();
    this.ensureTargets(width, height);

    const enc = this.device.createCommandEncoder();
    const seedPipe = this.seedPipeline as IGpuPipelineHandle;
    const stepPipe = this.stepPipeline as IGpuPipelineHandle;
    const resPipe = this.resolvePipeline as IGpuPipelineHandle;
    const stepBuf = this.stepUniformBuffer as IGpuBufferHandle;
    const resBuf = this.resolveUniformBuffer as IGpuBufferHandle;
    let srcTex = this.pingTex as ICompositorTextureHandle;
    let dstTex = this.pongTex as ICompositorTextureHandle;

    this.runSeedPass(enc, seedPipe, mask.texture, srcTex);
    const boundedSteps = steps.slice(0, MAX_JFA_STEPS);
    for (let i = 0; i < boundedSteps.length; i += 1) {
      const dynOffset = i * this.uniformStride;
      this.stepUniformStaging[0] = boundedSteps[i] ?? 1;
      this.stepUniformStaging[1] = width;
      this.stepUniformStaging[2] = height;
      this.stepUniformStaging[3] = 0;
      this.device.queue.writeBuffer(stepBuf, dynOffset, this.stepUniformStaging);
      const stepBg =
        srcTex === this.pingTex
          ? (this.stepBgPingToPong as IGpuResourceHandle)
          : (this.stepBgPongToPing as IGpuResourceHandle);
      this.runStepPass(enc, stepPipe, stepBg, dynOffset, dstTex);
      const swap = srcTex;
      srcTex = dstTex;
      dstTex = swap;
    }

    this.resolveUniformStaging[0] = mask.featherRadiusPx;
    this.resolveUniformStaging[1] = width;
    this.resolveUniformStaging[2] = height;
    this.resolveUniformStaging[3] = 0;
    this.device.queue.writeBuffer(resBuf, 0, this.resolveUniformStaging);
    const outTex = this.outputTex as ICompositorTextureHandle;
    this.runResolvePass(enc, resPipe, resBuf, mask.texture, srcTex, outTex);
    this.device.queue.submit([enc.finish()]);
    return { outputTexture: outTex, passCount: boundedSteps.length };
  }

  public invalidateDeviceResources(): void {
    this.seedBgl = null;
    this.stepBgl = null;
    this.resolveBgl = null;
    this.seedPipeline = null;
    this.stepPipeline = null;
    this.resolvePipeline = null;
    this.stepUniformBuffer = null;
    this.resolveUniformBuffer = null;
    this.pingTex = null;
    this.pongTex = null;
    this.outputTex = null;
    this.allocatedW = 0;
    this.allocatedH = 0;
    this.clearBindGroups();
  }

  public rebindDevice(device: IGpuCompositorDevicePort): void {
    this.dispose();
    this.device = device;
  }

  public dispose(): void {
    this.destroyTargets();
    this.stepUniformBuffer?.destroy();
    this.resolveUniformBuffer?.destroy();
    this.invalidateDeviceResources();
  }

  private ensurePipelines(): void {
    if (this.seedPipeline !== null) return;
    this.uniformStride = Math.max(
      LAYER_UNIFORM_STRIDE_BYTES,
      this.device.limits?.minUniformBufferOffsetAlignment ?? LAYER_UNIFORM_STRIDE_BYTES,
    );
    this.seedBgl = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
        },
      ],
    });
    this.stepBgl = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: 16 },
        },
        {
          binding: 1,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          texture: { sampleType: "uint", viewDimension: "2d" },
        },
      ],
    });
    this.resolveBgl = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          buffer: { type: "uniform", hasDynamicOffset: false, minBindingSize: 16 },
        },
        {
          binding: 1,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
        },
        {
          binding: 2,
          visibility: GPU_SHADER_STAGE_FRAGMENT,
          texture: { sampleType: "uint", viewDimension: "2d" },
        },
      ],
    });

    const seedMod = this.device.createShaderModule({ code: JFA_SEED_WGSL });
    const stepMod = this.device.createShaderModule({ code: JFA_STEP_WGSL });
    const resMod = this.device.createShaderModule({ code: JFA_RESOLVE_WGSL });
    this.seedPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.seedBgl] }),
      vertex: { module: seedMod, entryPoint: "vsMain" },
      fragment: { module: seedMod, entryPoint: "fsMain", targets: [{ format: "rgba16uint" }] },
    }) as IGpuPipelineHandle;
    this.stepPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.stepBgl] }),
      vertex: { module: stepMod, entryPoint: "vsMain" },
      fragment: { module: stepMod, entryPoint: "fsMain", targets: [{ format: "rgba16uint" }] },
    }) as IGpuPipelineHandle;
    this.resolvePipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.resolveBgl] }),
      vertex: { module: resMod, entryPoint: "vsMain" },
      fragment: { module: resMod, entryPoint: "fsMain", targets: [{ format: "rgba8unorm" }] },
    }) as IGpuPipelineHandle;
    this.stepUniformBuffer = this.device.createBuffer({
      size: MAX_JFA_STEPS * this.uniformStride,
      usage: GPU_BUFFER_USAGE_UNIFORM | GPU_BUFFER_USAGE_COPY_DST,
    });
    this.resolveUniformBuffer = this.device.createBuffer({
      size: this.uniformStride,
      usage: GPU_BUFFER_USAGE_UNIFORM | GPU_BUFFER_USAGE_COPY_DST,
    });
  }

  private ensureTargets(width: number, height: number): void {
    if (this.outputTex !== null && this.allocatedW === width && this.allocatedH === height) {
      return;
    }
    this.destroyTargets();
    const usage = GPU_TEX_USAGE_RENDER_ATTACHMENT | GPU_TEX_USAGE_TEXTURE_BINDING;
    this.pingTex = this.device.createTexture({
      size: { width, height },
      format: "rgba16uint",
      usage,
    });
    this.pongTex = this.device.createTexture({
      size: { width, height },
      format: "rgba16uint",
      usage,
    });
    this.outputTex = this.device.createTexture({
      size: { width, height },
      format: "rgba8unorm",
      usage,
    });
    const stepBuf = this.stepUniformBuffer as IGpuBufferHandle;
    const stepBgl = this.stepBgl as IGpuResourceHandle;
    this.stepBgPingToPong = this.device.createBindGroup({
      layout: stepBgl,
      entries: [
        { binding: 0, resource: { buffer: stepBuf, size: 16 } },
        { binding: 1, resource: this.pingTex.createView() },
      ],
    });
    this.stepBgPongToPing = this.device.createBindGroup({
      layout: stepBgl,
      entries: [
        { binding: 0, resource: { buffer: stepBuf, size: 16 } },
        { binding: 1, resource: this.pongTex.createView() },
      ],
    });
    this.allocatedW = width;
    this.allocatedH = height;
  }

  private clearBindGroups(): void {
    this.seedBg = null;
    this.cachedSeedSrc = null;
    this.stepBgPingToPong = null;
    this.stepBgPongToPing = null;
    this.resolveBgFromPing = null;
    this.resolveBgFromPong = null;
    this.cachedResolveSrc = null;
  }

  private destroyTargets(): void {
    this.pingTex?.destroy();
    this.pongTex?.destroy();
    this.outputTex?.destroy();
    this.pingTex = null;
    this.pongTex = null;
    this.outputTex = null;
    this.clearBindGroups();
  }

  private runSeedPass(
    enc: ReturnType<IGpuCompositorDevicePort["createCommandEncoder"]>,
    pipeline: IGpuPipelineHandle,
    srcMask: IGpuTextureHandle | ICompositorTextureHandle,
    dst: ICompositorTextureHandle,
  ): void {
    if (this.seedBg === null || this.cachedSeedSrc !== srcMask) {
      this.seedBg = this.device.createBindGroup({
        layout: this.seedBgl as IGpuResourceHandle,
        entries: [{ binding: 0, resource: srcMask.createView() }],
      });
      this.cachedSeedSrc = srcMask;
    }
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: dst.createView(), loadOp: "clear", storeOp: "store" }],
    });
    rp.setPipeline(pipeline);
    rp.setBindGroup(0, this.seedBg);
    rp.draw(3);
    rp.end();
  }

  private runStepPass(
    enc: ReturnType<IGpuCompositorDevicePort["createCommandEncoder"]>,
    pipeline: IGpuPipelineHandle,
    bindGroup: IGpuResourceHandle,
    dynOffset: number,
    dst: ICompositorTextureHandle,
  ): void {
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: dst.createView(), loadOp: "clear", storeOp: "store" }],
    });
    rp.setPipeline(pipeline);
    rp.setBindGroup(0, bindGroup, [dynOffset]);
    rp.draw(3);
    rp.end();
  }

  private runResolvePass(
    enc: ReturnType<IGpuCompositorDevicePort["createCommandEncoder"]>,
    pipeline: IGpuPipelineHandle,
    uniformBuf: IGpuBufferHandle,
    srcMask: IGpuTextureHandle | ICompositorTextureHandle,
    seedTex: ICompositorTextureHandle,
    dst: ICompositorTextureHandle,
  ): void {
    if (this.cachedResolveSrc !== srcMask) {
      this.resolveBgFromPing = null;
      this.resolveBgFromPong = null;
      this.cachedResolveSrc = srcMask;
    }
    const isPing = seedTex === this.pingTex;
    let bg = isPing ? this.resolveBgFromPing : this.resolveBgFromPong;
    if (bg === null) {
      bg = this.device.createBindGroup({
        layout: this.resolveBgl as IGpuResourceHandle,
        entries: [
          { binding: 0, resource: { buffer: uniformBuf, size: 16 } },
          { binding: 1, resource: srcMask.createView() },
          { binding: 2, resource: seedTex.createView() },
        ],
      });
      if (isPing) this.resolveBgFromPing = bg;
      else this.resolveBgFromPong = bg;
    }
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: dst.createView(), loadOp: "clear", storeOp: "store" }],
    });
    rp.setPipeline(pipeline);
    rp.setBindGroup(0, bg);
    rp.draw(3);
    rp.end();
  }
}
