import { describe, expect, it, vi } from "vitest";
import {
  EXTERNAL_BLIT_WGSL,
  GPU_TEXTURE_USAGE_RENDER_AND_BIND,
  GpuExternalTextureUploader,
} from "../../src/decode/gpu-uploader";
import type {
  IDecodedFrameHandle,
  IDpbHandleAuditor,
  IGpuDevicePort,
  IGpuResourceHandle,
  IGpuTextureHandle,
  TexturePixelFormat,
} from "../../src/decode/types";

interface MockHarnessOptions {
  readonly failOnImportExternalTexture?: Error;
  readonly failOnQueueSubmit?: Error;
  readonly withGetBindGroupLayout?: boolean;
}

function createMockFrame(callLog: string[], timestampUs = 1000): IDecodedFrameHandle {
  return {
    timestamp: timestampUs,
    duration: 33_333,
    displayWidth: 1920,
    displayHeight: 1080,
    close: vi.fn(() => {
      callLog.push("frame.close");
    }),
  };
}

function createMockAuditor(callLog: string[]): IDpbHandleAuditor {
  return {
    onFrameOpen: vi.fn(() => {
      callLog.push("auditor.onFrameOpen");
    }),
    onExternalTextureImport: vi.fn(() => {
      callLog.push("auditor.onExternalTextureImport");
    }),
    onCommandEncode: vi.fn(() => {
      callLog.push("auditor.onCommandEncode");
    }),
    onQueueSubmit: vi.fn(() => {
      callLog.push("auditor.onQueueSubmit");
    }),
    onFrameClose: vi.fn(() => {
      callLog.push("auditor.onFrameClose");
    }),
    onTextureAllocate: vi.fn(() => {
      callLog.push("auditor.onTextureAllocate");
    }),
    onTextureDestroy: vi.fn(() => {
      callLog.push("auditor.onTextureDestroy");
    }),
    getSummary: vi.fn(() => ({
      openedFrames: 0,
      closedFrames: 0,
      leakedFrames: 0,
      maxConcurrentOpenFrames: 0,
      submitBeforeCloseViolations: 0,
      peakVramBytes: 0,
      allocatedTextures: 0,
      destroyedTextures: 0,
      liveTextures: 0,
    })),
  };
}

function createMockGpuDevice(callLog: string[], options: MockHarnessOptions = {}) {
  const createdTextures: IGpuTextureHandle[] = [];
  const samplerHandle: IGpuResourceHandle = { kind: "sampler" };
  const shaderModuleHandle: IGpuResourceHandle = { kind: "shader" };
  const bindGroupHandle: IGpuResourceHandle = { kind: "bindGroup" };
  const commandBufferHandle: IGpuResourceHandle = { kind: "commandBuffer" };
  const bindGroupLayoutHandle: IGpuResourceHandle = { kind: "bindGroupLayout" };

  const device: IGpuDevicePort = {
    createTexture: vi.fn((descriptor) => {
      callLog.push("createTexture");
      const viewHandle = { kind: "textureView" };
      const texture: IGpuTextureHandle = {
        width: descriptor.size.width,
        height: descriptor.size.height,
        format: descriptor.format,
        createView: vi.fn(() => viewHandle),
        destroy: vi.fn(() => {
          callLog.push("targetTexture.destroy");
        }),
      };
      createdTextures.push(texture);
      return texture;
    }),
    importExternalTexture: vi.fn(() => {
      callLog.push("importExternalTexture");
      if (options.failOnImportExternalTexture !== undefined) {
        throw options.failOnImportExternalTexture;
      }
      return { kind: "externalTexture" };
    }),
    createShaderModule: vi.fn(() => {
      callLog.push("createShaderModule");
      return shaderModuleHandle;
    }),
    createSampler: vi.fn(() => {
      callLog.push("createSampler");
      return samplerHandle;
    }),
    createRenderPipeline: vi.fn(() => {
      callLog.push("createRenderPipeline");
      if (options.withGetBindGroupLayout) {
        return {
          kind: "pipeline",
          getBindGroupLayout: vi.fn(() => bindGroupLayoutHandle),
        };
      }
      return { kind: "pipeline" };
    }),
    createBindGroup: vi.fn(() => {
      callLog.push("createBindGroup");
      return bindGroupHandle;
    }),
    createCommandEncoder: vi.fn(() => ({
      beginRenderPass: vi.fn(() => {
        callLog.push("beginRenderPass");
        return {
          setPipeline: vi.fn(() => {
            callLog.push("setPipeline");
          }),
          setBindGroup: vi.fn(() => {
            callLog.push("setBindGroup");
          }),
          draw: vi.fn((vertexCount: number) => {
            callLog.push(`draw(${vertexCount})`);
          }),
          end: vi.fn(() => {
            callLog.push("end");
          }),
        };
      }),
      finish: vi.fn(() => {
        callLog.push("finish");
        return commandBufferHandle;
      }),
    })),
    queue: {
      submit: vi.fn(() => {
        callLog.push("queue.submit");
        if (options.failOnQueueSubmit !== undefined) {
          throw options.failOnQueueSubmit;
        }
      }),
    },
  };

  return { device, createdTextures, bindGroupLayoutHandle };
}

describe("GpuExternalTextureUploader", () => {
  it("exports valid EXTERNAL_BLIT_WGSL shader and GPU_TEXTURE_USAGE_RENDER_AND_BIND flags", () => {
    expect(GPU_TEXTURE_USAGE_RENDER_AND_BIND).toBe(0x02 | 0x04 | 0x10);
    expect(EXTERNAL_BLIT_WGSL).toContain("@vertex");
    expect(EXTERNAL_BLIT_WGSL).toContain("fn vsMain(@builtin(vertex_index) idx: u32)");
    expect(EXTERNAL_BLIT_WGSL).toContain("@group(0) @binding(0) var srcSampler: sampler;");
    expect(EXTERNAL_BLIT_WGSL).toContain("@group(0) @binding(1) var srcTex: texture_external;");
    expect(EXTERNAL_BLIT_WGSL).toContain("@fragment");
    expect(EXTERNAL_BLIT_WGSL).toContain("textureSampleBaseClampToEdge(srcTex, srcSampler, in.uv)");

    const openBraces = (EXTERNAL_BLIT_WGSL.match(/\{/g) ?? []).length;
    const closeBraces = (EXTERNAL_BLIT_WGSL.match(/\}/g) ?? []).length;
    expect(openBraces).toBeGreaterThan(0);
    expect(openBraces).toBe(closeBraces);
  });

  it("returns targetTexture synchronously and executes exact WebGPU and auditor call order", () => {
    const callLog: string[] = [];
    const { device, createdTextures, bindGroupLayoutHandle } = createMockGpuDevice(callLog, {
      withGetBindGroupLayout: true,
    });
    const auditor = createMockAuditor(callLog);
    const frame = createMockFrame(callLog);
    const uploader = new GpuExternalTextureUploader(device, auditor);

    const result = uploader.uploadVideoFrameToTexture(frame, 1280, 720, "rgba8unorm");

    expect(result).not.toBeInstanceOf(Promise);
    expect(result).toBe(createdTextures[0]);
    expect(device.createTexture).toHaveBeenCalledWith({
      size: { width: 1280, height: 720 },
      format: "rgba8unorm",
      usage: GPU_TEXTURE_USAGE_RENDER_AND_BIND,
    });
    expect(device.createBindGroup).toHaveBeenCalledWith({
      layout: bindGroupLayoutHandle,
      entries: [
        { binding: 0, resource: { kind: "sampler" } },
        { binding: 1, resource: { kind: "externalTexture" } },
      ],
    });
    expect(auditor.onTextureAllocate).toHaveBeenCalledWith(1280 * 720 * 4);
    expect(auditor.onTextureDestroy).not.toHaveBeenCalled();

    const orderedSteps = callLog.filter((entry) =>
      [
        "createTexture",
        "importExternalTexture",
        "beginRenderPass",
        "draw(3)",
        "finish",
        "queue.submit",
        "frame.close",
      ].includes(entry),
    );
    expect(orderedSteps).toEqual([
      "createTexture",
      "importExternalTexture",
      "beginRenderPass",
      "draw(3)",
      "finish",
      "queue.submit",
      "frame.close",
    ]);

    const auditorSteps = callLog.filter((entry) => entry.startsWith("auditor."));
    expect(auditorSteps).toEqual([
      "auditor.onFrameOpen",
      "auditor.onTextureAllocate",
      "auditor.onExternalTextureImport",
      "auditor.onCommandEncode",
      "auditor.onQueueSubmit",
      "auditor.onFrameClose",
    ]);
  });

  it("closes frame, destroys targetTexture, and reports onTextureDestroy when importExternalTexture throws", () => {
    const callLog: string[] = [];
    const importError = new Error("expired VideoFrame");
    const { device, createdTextures } = createMockGpuDevice(callLog, {
      failOnImportExternalTexture: importError,
    });
    const auditor = createMockAuditor(callLog);
    const frame = createMockFrame(callLog);
    const uploader = new GpuExternalTextureUploader(device, auditor);

    expect(() => uploader.uploadVideoFrameToTexture(frame, 640, 360, "rgba8unorm")).toThrow(
      importError,
    );

    expect(createdTextures).toHaveLength(1);
    const [allocatedTexture] = createdTextures;
    expect(allocatedTexture?.destroy).toHaveBeenCalledTimes(1);
    expect(frame.close).toHaveBeenCalledTimes(1);
    expect(device.queue.submit).not.toHaveBeenCalled();
    expect(auditor.onTextureAllocate).toHaveBeenCalledWith(640 * 360 * 4);
    expect(auditor.onTextureDestroy).toHaveBeenCalledWith(640 * 360 * 4);
    expect(auditor.onFrameClose).toHaveBeenCalledWith(frame);
  });

  it("closes frame, destroys targetTexture, and reports onTextureDestroy when queue.submit throws", () => {
    const callLog: string[] = [];
    const submitError = new Error("GPUDevice lost during submit");
    const { device, createdTextures } = createMockGpuDevice(callLog, {
      failOnQueueSubmit: submitError,
    });
    const auditor = createMockAuditor(callLog);
    const frame = createMockFrame(callLog);
    const uploader = new GpuExternalTextureUploader(device, auditor);

    expect(() => uploader.uploadVideoFrameToTexture(frame, 320, 180, "rgba16float")).toThrow(
      submitError,
    );

    expect(createdTextures).toHaveLength(1);
    const [allocatedTexture] = createdTextures;
    expect(allocatedTexture?.destroy).toHaveBeenCalledTimes(1);
    expect(frame.close).toHaveBeenCalledTimes(1);
    expect(auditor.onTextureAllocate).toHaveBeenCalledWith(320 * 180 * 8);
    expect(auditor.onTextureDestroy).toHaveBeenCalledWith(320 * 180 * 8);
    expect(auditor.onFrameClose).toHaveBeenCalledWith(frame);
    expect(callLog.indexOf("queue.submit")).toBeLessThan(callLog.indexOf("frame.close"));
  });

  it("caches shaderModule, sampler, and format-keyed pipelines across 5 uploads without rebuilds", () => {
    const callLog: string[] = [];
    const { device } = createMockGpuDevice(callLog);
    const uploader = new GpuExternalTextureUploader(device);

    for (let index = 0; index < 5; index += 1) {
      const frame = createMockFrame(callLog, index * 33_333);
      uploader.uploadVideoFrameToTexture(frame, 1280, 720, "rgba8unorm");
    }

    expect(device.createShaderModule).toHaveBeenCalledTimes(1);
    expect(device.createSampler).toHaveBeenCalledTimes(1);
    expect(device.createRenderPipeline).toHaveBeenCalledTimes(1);
    expect(device.createTexture).toHaveBeenCalledTimes(5);
    expect(device.queue.submit).toHaveBeenCalledTimes(5);

    const hdrFrame = createMockFrame(callLog, 200_000);
    uploader.uploadVideoFrameToTexture(hdrFrame, 1280, 720, "rgba16float");

    expect(device.createShaderModule).toHaveBeenCalledTimes(1);
    expect(device.createSampler).toHaveBeenCalledTimes(1);
    expect(device.createRenderPipeline).toHaveBeenCalledTimes(2);
  });

  it("rebuilds shaderModule, sampler, and pipeline after invalidateDeviceResources()", () => {
    const callLog: string[] = [];
    const { device } = createMockGpuDevice(callLog);
    const uploader = new GpuExternalTextureUploader(device);

    const format: TexturePixelFormat = "rgba8unorm";
    uploader.uploadVideoFrameToTexture(createMockFrame(callLog, 0), 640, 360, format);
    expect(device.createShaderModule).toHaveBeenCalledTimes(1);
    expect(device.createSampler).toHaveBeenCalledTimes(1);
    expect(device.createRenderPipeline).toHaveBeenCalledTimes(1);

    uploader.invalidateDeviceResources();

    uploader.uploadVideoFrameToTexture(createMockFrame(callLog, 33_333), 640, 360, format);
    expect(device.createShaderModule).toHaveBeenCalledTimes(2);
    expect(device.createSampler).toHaveBeenCalledTimes(2);
    expect(device.createRenderPipeline).toHaveBeenCalledTimes(2);
  });

  it("closes frame even when texture dimensions are invalid", () => {
    const callLog: string[] = [];
    const { device } = createMockGpuDevice(callLog);
    const auditor = createMockAuditor(callLog);
    const frame = createMockFrame(callLog);
    const uploader = new GpuExternalTextureUploader(device, auditor);

    expect(() => uploader.uploadVideoFrameToTexture(frame, 0, 720, "rgba8unorm")).toThrow(
      RangeError,
    );

    expect(device.createTexture).not.toHaveBeenCalled();
    expect(frame.close).toHaveBeenCalledTimes(1);
    expect(auditor.onFrameOpen).toHaveBeenCalledWith(frame);
    expect(auditor.onFrameClose).toHaveBeenCalledWith(frame);
  });
});
