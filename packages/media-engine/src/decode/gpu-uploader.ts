import {
  computeTextureByteSize,
  type IDecodedFrameHandle,
  type IDpbHandleAuditor,
  type IGpuDevicePort,
  type IGpuExternalTextureHandle,
  type IGpuFrameUploaderPort,
  type IGpuResourceHandle,
  type IGpuTextureHandle,
  type TexturePixelFormat,
} from "./types";

/** GPUTextureUsage flags: COPY_DST (0x02) | TEXTURE_BINDING (0x04) | RENDER_ATTACHMENT (0x10). */
export const GPU_TEXTURE_USAGE_RENDER_AND_BIND = 0x02 | 0x04 | 0x10;

const FULLSCREEN_VERTEX_COUNT = 3;

/** Fullscreen-triangle WGSL shader sampling a `texture_external` via `textureSampleBaseClampToEdge`. */
export const EXTERNAL_BLIT_WGSL = /* wgsl */ `
struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex fn vsMain(@builtin(vertex_index) idx: u32) -> VsOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0),
  );
  var uvs = array<vec2<f32>, 3>(
    vec2<f32>(0.0, 1.0),
    vec2<f32>(2.0, 1.0),
    vec2<f32>(0.0, -1.0),
  );
  var out: VsOut;
  out.position = vec4<f32>(positions[idx], 0.0, 1.0);
  out.uv = uvs[idx];
  return out;
}

@group(0) @binding(0) var srcSampler: sampler;
@group(0) @binding(1) var srcTex: texture_external;

@fragment fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  return textureSampleBaseClampToEdge(srcTex, srcSampler, in.uv);
}
`;

function resolveBindGroupLayout(pipeline: IGpuResourceHandle): unknown {
  const maybePipeline = pipeline as { getBindGroupLayout?: (index: number) => unknown };
  if (typeof maybePipeline.getBindGroupLayout === "function") {
    return maybePipeline.getBindGroupLayout(0);
  }
  return pipeline;
}

/**
 * Synchronous WebGPU uploader copying each decoded `VideoFrame` into a cached `GPUTexture`
 * via `importExternalTexture` + fullscreen blit before closing the hardware handle.
 */
export class GpuExternalTextureUploader implements IGpuFrameUploaderPort {
  private readonly device: IGpuDevicePort;
  private readonly auditor: IDpbHandleAuditor | undefined;
  private shaderModule: IGpuResourceHandle | null = null;
  private sampler: IGpuResourceHandle | null = null;
  private readonly pipelines = new Map<TexturePixelFormat, IGpuResourceHandle>();

  public constructor(device: IGpuDevicePort, auditor?: IDpbHandleAuditor) {
    this.device = device;
    this.auditor = auditor;
  }

  /** Clears lazily cached GPU resources after a `device.lost` recovery event. */
  public invalidateDeviceResources(): void {
    this.shaderModule = null;
    this.sampler = null;
    this.pipelines.clear();
  }

  /**
   * Synchronously blits `frame` into a newly allocated `GPUTexture` and submits the
   * command buffer strictly before `frame.close()` runs in `finally`.
   */
  public uploadVideoFrameToTexture(
    frame: IDecodedFrameHandle,
    widthPx: number,
    heightPx: number,
    format: TexturePixelFormat,
  ): IGpuTextureHandle {
    this.auditor?.onFrameOpen(frame);

    try {
      const byteSize = computeTextureByteSize(widthPx, heightPx, format);
      const targetTexture = this.device.createTexture({
        size: { width: widthPx, height: heightPx },
        format,
        usage: GPU_TEXTURE_USAGE_RENDER_AND_BIND,
      });
      this.auditor?.onTextureAllocate(byteSize);

      try {
        return this.encodeAndSubmitUpload(frame, targetTexture, format);
      } catch (error) {
        targetTexture.destroy();
        this.auditor?.onTextureDestroy(byteSize);
        throw error;
      }
    } finally {
      frame.close();
      this.auditor?.onFrameClose(frame);
    }
  }

  private encodeAndSubmitUpload(
    frame: IDecodedFrameHandle,
    targetTexture: IGpuTextureHandle,
    format: TexturePixelFormat,
  ): IGpuTextureHandle {
    const sampler = this.ensureSampler();
    const pipeline = this.ensurePipeline(format);
    const externalTexture: IGpuExternalTextureHandle = this.device.importExternalTexture({
      source: frame,
    });
    this.auditor?.onExternalTextureImport(frame);

    const bindGroup = this.device.createBindGroup({
      layout: resolveBindGroupLayout(pipeline),
      entries: [
        { binding: 0, resource: sampler },
        { binding: 1, resource: externalTexture },
      ],
    });

    const commandEncoder = this.device.createCommandEncoder();
    const renderPass = commandEncoder.beginRenderPass({
      colorAttachments: [
        {
          view: targetTexture.createView(),
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    renderPass.setPipeline(pipeline);
    renderPass.setBindGroup(0, bindGroup);
    renderPass.draw(FULLSCREEN_VERTEX_COUNT);
    renderPass.end();

    const commandBuffer = commandEncoder.finish();
    this.auditor?.onCommandEncode(frame);

    this.device.queue.submit([commandBuffer]);
    this.auditor?.onQueueSubmit(frame);
    return targetTexture;
  }

  private ensureSampler(): IGpuResourceHandle {
    if (this.sampler === null) {
      this.sampler = this.device.createSampler({ magFilter: "linear", minFilter: "linear" });
    }
    return this.sampler;
  }

  private ensureShaderModule(): IGpuResourceHandle {
    if (this.shaderModule === null) {
      this.shaderModule = this.device.createShaderModule({ code: EXTERNAL_BLIT_WGSL });
    }
    return this.shaderModule;
  }

  private ensurePipeline(format: TexturePixelFormat): IGpuResourceHandle {
    const cached = this.pipelines.get(format);
    if (cached !== undefined) {
      return cached;
    }

    const shaderModule = this.ensureShaderModule();
    const pipeline = this.device.createRenderPipeline({
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vsMain",
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fsMain",
        targets: [{ format }],
      },
      primitive: {
        topology: "triangle-list",
      },
    });
    this.pipelines.set(format, pipeline);
    return pipeline;
  }
}
