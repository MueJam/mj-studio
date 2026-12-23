import type {
  CompositorBindGroupLayoutEntry,
  CompositorTextureDescriptor,
  ICompositorTextureHandle,
  IGpuBufferHandle,
  IGpuCompositorCommandEncoderPort,
  IGpuCompositorDevicePort,
  IGpuCompositorRenderPassPort,
  IGpuDeviceLostInfo,
  IGpuResourceHandle,
} from "../../src/gpu/types";

export interface RecordedDrawCall {
  readonly pipeline: IGpuResourceHandle | null;
  readonly vertexCount: number;
  readonly instanceCount: number;
  readonly firstInstance: number;
  readonly dynamicOffsets: readonly number[];
  readonly bindGroups: ReadonlyArray<IGpuResourceHandle | null>;
}

export interface RecordedWriteBuffer {
  readonly buffer: IGpuBufferHandle;
  readonly bufferOffset: number;
  readonly byteLength: number;
}

export interface RecordedWriteTexture {
  readonly texture: ICompositorTextureHandle;
  readonly bytesPerRow: number;
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
}

export interface MockDeviceCounters {
  createTexture: number;
  destroyTexture: number;
  createBuffer: number;
  destroyBuffer: number;
  createShaderModule: number;
  createSampler: number;
  createBindGroupLayout: number;
  createPipelineLayout: number;
  createRenderPipeline: number;
  createBindGroup: number;
  writeBuffer: number;
  writeTexture: number;
  submit: number;
  drawCalls: number;
}

export interface MockGpuDeviceBundle {
  readonly device: IGpuCompositorDevicePort;
  readonly counters: MockDeviceCounters;
  readonly draws: RecordedDrawCall[];
  readonly bufferWrites: RecordedWriteBuffer[];
  readonly textureWrites: RecordedWriteTexture[];
  readonly shaderSources: string[];
  readonly createdTextures: ICompositorTextureHandle[];
  readonly createdBuffers: IGpuBufferHandle[];
  readonly destroyedTextureSet: Set<ICompositorTextureHandle>;
  readonly destroyedBufferSet: Set<IGpuBufferHandle>;
  readonly createdPipelines: Array<Record<string, unknown>>;
  triggerDeviceLost(info?: IGpuDeviceLostInfo): void;
  resetPerFrameTracking(): void;
  createExternalTexture(
    width: number,
    height: number,
    format: "rgba8unorm" | "rgba16float",
  ): ICompositorTextureHandle;
}

interface MockBgl {
  readonly kind: "bgl";
  readonly entries: readonly CompositorBindGroupLayoutEntry[];
}

interface MockBg {
  readonly kind: "bindGroup";
  readonly layout: MockBgl;
  readonly viewTextures: ICompositorTextureHandle[];
}

interface MockCommandBuffer {
  readonly kind: "commandBuffer";
  readonly referencedTextures: ICompositorTextureHandle[];
}

function extractViewTexture(resource: unknown): ICompositorTextureHandle | null {
  if (typeof resource === "object" && resource !== null && "viewOf" in resource) {
    return (resource as { readonly viewOf: ICompositorTextureHandle }).viewOf;
  }
  return null;
}

function assertElementRange(elemOffset: number, elemSize: number, totalElems: number): void {
  if (!Number.isSafeInteger(elemOffset) || elemOffset < 0 || elemOffset > totalElems) {
    throw new RangeError(
      `writeBuffer dataOffset ${elemOffset} out of range (elements=${totalElems}).`,
    );
  }
  if (!Number.isSafeInteger(elemSize) || elemSize < 0 || elemOffset + elemSize > totalElems) {
    throw new RangeError(
      `writeBuffer size ${elemSize} out of range (offset=${elemOffset}, elements=${totalElems}).`,
    );
  }
}

function validateWriteBufferCall(
  buffer: IGpuBufferHandle,
  bufferOffset: number,
  data: ArrayBufferView,
  dataOffset?: number,
  size?: number,
): number {
  if (!Number.isSafeInteger(bufferOffset) || bufferOffset < 0 || bufferOffset % 4 !== 0) {
    throw new RangeError(
      `writeBuffer bufferOffset must be non-negative multiple of 4, got ${bufferOffset}.`,
    );
  }
  const bpe =
    data instanceof DataView || !("BYTES_PER_ELEMENT" in data) ? 1 : Number(data.BYTES_PER_ELEMENT);
  const elemOffset = dataOffset ?? 0;
  const totalElems = Math.floor(data.byteLength / bpe);
  const elemSize = size ?? totalElems - elemOffset;
  assertElementRange(elemOffset, elemSize, totalElems);
  const byteSize = elemSize * bpe;
  if (byteSize % 4 !== 0 || bufferOffset + byteSize > buffer.size) {
    throw new RangeError(
      `writeBuffer invalid byteSize ${byteSize} at offset ${bufferOffset} (buf=${buffer.size}).`,
    );
  }
  return byteSize;
}

function validateDynamicOffsets(
  layout: MockBgl,
  dynamicOffsets: readonly number[] | undefined,
  alignment: number,
): void {
  const expected = layout.entries.filter((e) => e.buffer?.hasDynamicOffset === true).length;
  const actual = dynamicOffsets?.length ?? 0;
  if (actual !== expected) {
    throw new Error(
      `setBindGroup dynamicOffsets mismatch: expected ${expected} (layout hasDynamicOffset), got ${actual}.`,
    );
  }
  if (dynamicOffsets === undefined) return;
  for (const offset of dynamicOffsets) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset % alignment !== 0) {
      throw new RangeError(
        `setBindGroup dynamicOffset ${offset} not aligned to minUniformBufferOffsetAlignment (${alignment}).`,
      );
    }
  }
}

function validateCreatePipeline(desc: Record<string, unknown>): void {
  if (desc.layout === "auto") {
    throw new Error("Mock strict mode rejects layout:'auto'; use explicit createPipelineLayout.");
  }
  const vertex = desc.vertex as
    | { readonly module?: { readonly code?: string }; readonly buffers?: unknown[] }
    | undefined;
  const code = vertex?.module?.code ?? "";
  if (
    code.includes("@location(0) rectPx") &&
    (!Array.isArray(vertex?.buffers) || vertex.buffers.length === 0)
  ) {
    throw new Error(
      "Pipeline shader declares @location vertex inputs without vertex.buffers layout.",
    );
  }
}

/** Strict stateful mock `IGpuCompositorDevicePort` enforcing real WebGPU validation rules. */
export function createMockCompositorDevice(opts?: {
  readonly maxTextureDimension2D?: number;
  readonly minUniformBufferOffsetAlignment?: number;
}): MockGpuDeviceBundle {
  const alignment = opts?.minUniformBufferOffsetAlignment ?? 256;
  const counters: MockDeviceCounters = {
    createTexture: 0,
    destroyTexture: 0,
    createBuffer: 0,
    destroyBuffer: 0,
    createShaderModule: 0,
    createSampler: 0,
    createBindGroupLayout: 0,
    createPipelineLayout: 0,
    createRenderPipeline: 0,
    createBindGroup: 0,
    writeBuffer: 0,
    writeTexture: 0,
    submit: 0,
    drawCalls: 0,
  };
  const draws: RecordedDrawCall[] = [];
  const bufferWrites: RecordedWriteBuffer[] = [];
  const textureWrites: RecordedWriteTexture[] = [];
  const shaderSources: string[] = [];
  const createdTextures: ICompositorTextureHandle[] = [];
  const createdBuffers: IGpuBufferHandle[] = [];
  const destroyedTextureSet = new Set<ICompositorTextureHandle>();
  const destroyedBufferSet = new Set<IGpuBufferHandle>();
  const createdPipelines: Array<Record<string, unknown>> = [];

  let resolveLost!: (info: IGpuDeviceLostInfo) => void;
  const lost = new Promise<IGpuDeviceLostInfo>((resolve) => {
    resolveLost = resolve;
  });

  const makeCommandEncoder = (): IGpuCompositorCommandEncoderPort => {
    const referencedTextures: ICompositorTextureHandle[] = [];
    return {
      beginRenderPass: (rpDesc) => {
        for (const att of rpDesc.colorAttachments) {
          const t = extractViewTexture(att.view);
          if (t !== null) referencedTextures.push(t);
        }
        let currentPipeline: IGpuResourceHandle | null = null;
        const bound: Array<IGpuResourceHandle | null> = [null, null];
        const dynByGroup: Array<readonly number[]> = [[], []];
        const pass: IGpuCompositorRenderPassPort = {
          setPipeline: (pipeline) => {
            currentPipeline = pipeline;
          },
          setBindGroup: (index, bg, dynamicOffsets) => {
            const mockBg = bg as MockBg;
            validateDynamicOffsets(mockBg.layout, dynamicOffsets, alignment);
            referencedTextures.push(...mockBg.viewTextures);
            bound[index] = bg;
            dynByGroup[index] = dynamicOffsets !== undefined ? [...dynamicOffsets] : [];
          },
          setVertexBuffer: () => {},
          draw: (vertexCount, instanceCount = 1, _firstVertex = 0, firstInstance = 0) => {
            counters.drawCalls += 1;
            draws.push({
              pipeline: currentPipeline,
              vertexCount,
              instanceCount,
              firstInstance,
              dynamicOffsets: [...(dynByGroup[0] ?? []), ...(dynByGroup[1] ?? [])],
              bindGroups: [...bound],
            });
          },
          end: () => {},
        };
        return pass;
      },
      finish: (): MockCommandBuffer => ({ kind: "commandBuffer", referencedTextures }),
    };
  };

  const device: IGpuCompositorDevicePort = {
    limits: {
      maxTextureDimension2D: opts?.maxTextureDimension2D ?? 8_192,
      minUniformBufferOffsetAlignment: alignment,
    },
    lost,
    createTexture: (desc: CompositorTextureDescriptor) => {
      const tex: ICompositorTextureHandle = {
        width: desc.size.width,
        height: desc.size.height,
        format: desc.format,
        createView: () => ({ viewOf: tex }),
        destroy: () => {
          if (!destroyedTextureSet.has(tex)) {
            destroyedTextureSet.add(tex);
            counters.destroyTexture += 1;
          }
        },
      };
      counters.createTexture += 1;
      createdTextures.push(tex);
      return tex;
    },
    createBuffer: (desc) => {
      const buf: IGpuBufferHandle = {
        size: desc.size,
        usage: desc.usage,
        destroy: () => {
          if (!destroyedBufferSet.has(buf)) {
            destroyedBufferSet.add(buf);
            counters.destroyBuffer += 1;
          }
        },
      };
      counters.createBuffer += 1;
      createdBuffers.push(buf);
      return buf;
    },
    importExternalTexture: ({ source }) => ({ externalOf: source }),
    createShaderModule: ({ code }) => {
      counters.createShaderModule += 1;
      shaderSources.push(code);
      return { kind: "shaderModule", code };
    },
    createSampler: (desc) => {
      counters.createSampler += 1;
      return { kind: "sampler", desc };
    },
    createBindGroupLayout: ({ entries }): MockBgl => {
      counters.createBindGroupLayout += 1;
      return { kind: "bgl", entries };
    },
    createPipelineLayout: ({ bindGroupLayouts }) => {
      counters.createPipelineLayout += 1;
      return { kind: "pipelineLayout", bindGroupLayouts };
    },
    createRenderPipeline: (desc) => {
      validateCreatePipeline(desc);
      counters.createRenderPipeline += 1;
      createdPipelines.push(desc);
      return { kind: "renderPipeline", desc };
    },
    createBindGroup: (desc): MockBg => {
      counters.createBindGroup += 1;
      const viewTextures: ICompositorTextureHandle[] = [];
      for (const entry of desc.entries) {
        const tex = extractViewTexture(entry.resource);
        if (tex !== null) viewTextures.push(tex);
      }
      return { kind: "bindGroup", layout: desc.layout as MockBgl, viewTextures };
    },
    createCommandEncoder: makeCommandEncoder,
    queue: {
      submit: (commandBuffers) => {
        for (const cb of commandBuffers) {
          const mockCb = cb as MockCommandBuffer;
          for (const tex of mockCb.referencedTextures ?? []) {
            if (destroyedTextureSet.has(tex)) {
              throw new Error("queue.submit referenced a texture that was already destroyed.");
            }
          }
        }
        counters.submit += 1;
      },
      writeBuffer: (buffer, bufferOffset, data, dataOffset, size) => {
        if (destroyedBufferSet.has(buffer)) throw new Error("writeBuffer on destroyed buffer.");
        const byteLength = validateWriteBufferCall(buffer, bufferOffset, data, dataOffset, size);
        counters.writeBuffer += 1;
        bufferWrites.push({ buffer, bufferOffset, byteLength });
      },
      writeTexture: (destination, data, dataLayout, size) => {
        if (destroyedTextureSet.has(destination.texture)) {
          throw new Error("writeTexture on destroyed texture.");
        }
        if (size.height > 1 && dataLayout.bytesPerRow % 256 !== 0) {
          throw new RangeError(
            `writeTexture bytesPerRow (${dataLayout.bytesPerRow}) must be multiple of 256.`,
          );
        }
        if (dataLayout.bytesPerRow < size.width * 4) {
          throw new RangeError(
            `writeTexture bytesPerRow ${dataLayout.bytesPerRow} < ${size.width * 4}.`,
          );
        }
        counters.writeTexture += 1;
        textureWrites.push({
          texture: destination.texture,
          bytesPerRow: dataLayout.bytesPerRow,
          width: size.width,
          height: size.height,
          byteLength: data.byteLength,
        });
      },
    },
  };

  return {
    device,
    counters,
    draws,
    bufferWrites,
    textureWrites,
    shaderSources,
    createdTextures,
    createdBuffers,
    destroyedTextureSet,
    destroyedBufferSet,
    createdPipelines,
    triggerDeviceLost: (info = { reason: "unknown", message: "synthetic loss" }) => {
      resolveLost(info);
    },
    resetPerFrameTracking: () => {
      draws.length = 0;
      bufferWrites.length = 0;
      textureWrites.length = 0;
    },
    createExternalTexture: (width, height, format) => ({
      width,
      height,
      format,
      createView: () => ({ externalView: true }),
      destroy: () => {},
    }),
  };
}
