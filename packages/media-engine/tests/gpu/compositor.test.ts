import { describe, expect, it, vi } from "vitest";
import { WebGpuCompositor } from "../../src/gpu/compositor";
import { JfaMaskFeatherPass } from "../../src/gpu/jfa-pass";
import {
  CAPTION_HEADER_FLOATS,
  CAPTION_QUAD_FLOATS,
  CompositorDeviceLostError,
  CompositorDisposedError,
  type LayerRenderInput,
} from "../../src/gpu/types";
import { createMockCompositorDevice } from "./mock-gpu-device";

function makeTransform(positionXNorm = 0.5) {
  return {
    masterWidthPx: 1920,
    masterHeightPx: 1080,
    positionXNorm,
    positionYNorm: 0.5,
    anchorXNorm: 0.5,
    anchorYNorm: 0.5,
    scaleX: 1,
    scaleY: 1,
    rotationRad: 0,
    fitMode: "contain" as const,
  };
}

function makeSimpleCaption(): Float32Array {
  const buf = new Float32Array(CAPTION_HEADER_FLOATS + CAPTION_QUAD_FLOATS);
  buf[0] = 1;
  buf[6] = 1;
  buf[7] = 32;
  buf[8] = 32;
  buf[CAPTION_HEADER_FLOATS + 2] = 20;
  buf[CAPTION_HEADER_FLOATS + 3] = 20;
  buf[CAPTION_HEADER_FLOATS + 10] = 4;
  return buf;
}

describe("JfaMaskFeatherPass", () => {
  it("skips when R<=0, runs floor(log2(R))+2 passes for powers of 2, and replaces mask texture on resize", () => {
    const mock = createMockCompositorDevice();
    const pass = new JfaMaskFeatherPass(mock.device);
    const srcMask = mock.createExternalTexture(64, 64, "rgba8unorm");

    const skipped = pass.execute({
      texture: srcMask,
      widthPx: 64,
      heightPx: 64,
      featherRadiusPx: 0,
    });
    expect(skipped.passCount).toBe(0);
    expect(skipped.outputTexture).toBe(srcMask);

    const active = pass.execute({
      texture: srcMask,
      widthPx: 64,
      heightPx: 64,
      featherRadiusPx: 8,
    });
    // Steps [8, 4, 2, 1, 1] = 5 flood passes.
    expect(active.passCount).toBe(5);
    expect(active.outputTexture).not.toBe(srcMask);

    const resized = pass.execute({
      texture: srcMask,
      widthPx: 128,
      heightPx: 128,
      featherRadiusPx: 4,
    });
    expect(resized.passCount).toBe(4);
    expect(resized.outputTexture).not.toBe(active.outputTexture);
    expect(mock.destroyedTextureSet.has(active.outputTexture as never)).toBe(true);
    pass.dispose();
  });
});

describe("WebGpuCompositor", () => {
  it("composites visible layers, culls off-canvas layers, and toggles HDR with zero pipeline rebuilds", () => {
    const mock = createMockCompositorDevice();
    const compositor = new WebGpuCompositor(mock.device, {
      targetFormat: "rgba8unorm",
      hdrToneMapEnabled: true,
    });
    const target = mock.createExternalTexture(1920, 1080, "rgba8unorm");
    const texA = mock.createExternalTexture(1920, 1080, "rgba8unorm");
    const texB = mock.createExternalTexture(1920, 1080, "rgba8unorm");
    const layers: readonly LayerRenderInput[] = [
      {
        layerId: "a",
        texture: texA,
        transform: makeTransform(0.5),
        opacity: 1,
        color: { transfer: "pq" },
      },
      { layerId: "offscreen", texture: texB, transform: makeTransform(4.0), opacity: 1 },
      { layerId: "b", texture: texB, transform: makeTransform(0.5), opacity: 0.75 },
    ];

    compositor.renderFrame({
      targetTexture: target,
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      layers,
    });
    const stats1 = compositor.getStats();
    expect(stats1.lastLayerDrawCount).toBe(2);
    expect(stats1.lastCulledLayerCount).toBe(1);
    expect(stats1.hdrToneMapEnabled).toBe(true);

    const pipelinesBeforeToggle = mock.counters.createRenderPipeline;
    compositor.setHdrToneMapEnabled(false);
    compositor.renderFrame({
      targetTexture: target,
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      layers,
    });
    expect(compositor.getStats().hdrToneMapEnabled).toBe(false);
    expect(mock.counters.createRenderPipeline).toBe(pipelinesBeforeToggle);

    compositor.dispose();
  });

  it("achieves zero steady-state allocations (incl. createBindGroup) across 120 consecutive frames", () => {
    const mock = createMockCompositorDevice();
    const compositor = new WebGpuCompositor(mock.device, { targetFormat: "rgba8unorm" });
    const target = mock.createExternalTexture(1920, 1080, "rgba8unorm");
    const layerTex = mock.createExternalTexture(1280, 720, "rgba8unorm");
    const maskTex = mock.createExternalTexture(128, 128, "rgba8unorm");
    const glyphAtlas = {
      widthPx: 32,
      heightPx: 32,
      dirtyRev: 1,
      rgba: new Uint8Array(32 * 32 * 4).fill(180),
    };
    const captionFlat = makeSimpleCaption();
    const request = {
      targetTexture: target,
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      layers: [
        {
          layerId: "main",
          texture: layerTex,
          transform: makeTransform(0.5),
          opacity: 1,
          mask: { texture: maskTex, widthPx: 128, heightPx: 128, featherRadiusPx: 8 },
        },
      ],
      captions: [{ flatBuffer: captionFlat, glyphAtlas, outlineWidthPx: 2.5 }],
    };

    // Warm-up frame 1 initializes lazy atlas/mask/bind groups.
    compositor.renderFrame(request);
    const baseline = { ...mock.counters };

    for (let frame = 0; frame < 120; frame += 1) {
      compositor.renderFrame(request);
    }

    expect(mock.counters.createBuffer).toBe(baseline.createBuffer);
    expect(mock.counters.createRenderPipeline).toBe(baseline.createRenderPipeline);
    expect(mock.counters.createShaderModule).toBe(baseline.createShaderModule);
    expect(mock.counters.createTexture).toBe(baseline.createTexture);
    expect(mock.counters.createBindGroup).toBe(baseline.createBindGroup);
    expect(mock.counters.writeTexture).toBe(baseline.writeTexture);
    expect(compositor.getStats().framesRendered).toBe(121);

    compositor.dispose();
  });

  it("handles device.lost recovery cleanly, ignores late stale loss events, and blocks disposed renders", async () => {
    const onDeviceLost = vi.fn();
    const mock1 = createMockCompositorDevice();
    const compositor = new WebGpuCompositor(mock1.device, {
      targetFormat: "rgba8unorm",
      onDeviceLost,
    });
    const target = mock1.createExternalTexture(1920, 1080, "rgba8unorm");
    const layerTex = mock1.createExternalTexture(1920, 1080, "rgba8unorm");
    const glyphAtlas = {
      widthPx: 32,
      heightPx: 32,
      dirtyRev: 2,
      rgba: new Uint8Array(32 * 32 * 4).fill(180),
    };

    compositor.renderFrame({
      targetTexture: target,
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      layers: [{ layerId: "l1", texture: layerTex, transform: makeTransform(0.5), opacity: 1 }],
      captions: [{ flatBuffer: makeSimpleCaption(), glyphAtlas }],
    });

    mock1.triggerDeviceLost({ reason: "unknown", message: "GPU reset" });
    await Promise.resolve();
    await Promise.resolve();

    expect(onDeviceLost).toHaveBeenCalledTimes(1);
    expect(compositor.getStats().state).toBe("lost");
    expect(compositor.getStats().uploadedGlyphDirtyRev).toBe(-1);
    expect(() =>
      compositor.renderFrame({
        targetTexture: target,
        canvasWidthPx: 1920,
        canvasHeightPx: 1080,
        layers: [],
      }),
    ).toThrow(CompositorDeviceLostError);

    const mock2 = createMockCompositorDevice();
    await compositor.recover(mock2.device);
    expect(compositor.getStats().state).toBe("ready");
    expect(compositor.getStats().deviceGeneration).toBe(2);

    compositor.renderFrame({
      targetTexture: mock2.createExternalTexture(1920, 1080, "rgba8unorm"),
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      layers: [
        {
          layerId: "l1",
          texture: mock2.createExternalTexture(1920, 1080, "rgba8unorm"),
          transform: makeTransform(0.5),
          opacity: 1,
        },
      ],
    });
    expect(compositor.getStats().lastLayerDrawCount).toBe(1);

    compositor.dispose();
    expect(() =>
      compositor.renderFrame({
        targetTexture: target,
        canvasWidthPx: 1920,
        canvasHeightPx: 1080,
        layers: [],
      }),
    ).toThrow(CompositorDisposedError);
  });

  it("handles multi-mask frames, 512B uniform alignment, blend state, and dispose-during-recover race", async () => {
    const mock = createMockCompositorDevice({ minUniformBufferOffsetAlignment: 512 });
    const compositor = new WebGpuCompositor(mock.device, { targetFormat: "rgba8unorm" });
    const target = mock.createExternalTexture(1920, 1080, "rgba8unorm");
    const texA = mock.createExternalTexture(1280, 720, "rgba8unorm");
    const texB = mock.createExternalTexture(1280, 720, "rgba8unorm");
    const mask64 = mock.createExternalTexture(64, 64, "rgba8unorm");
    const mask128 = mock.createExternalTexture(128, 128, "rgba8unorm");

    // Multi-mask with differing dimensions must NOT trigger use-after-destroy on queue.submit().
    compositor.renderFrame({
      targetTexture: target,
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      layers: [
        {
          layerId: "m1",
          texture: texA,
          transform: makeTransform(0.5),
          opacity: 1,
          mask: { texture: mask64, widthPx: 64, heightPx: 64, featherRadiusPx: 4 },
        },
        {
          layerId: "m2",
          texture: texB,
          transform: makeTransform(0.5),
          opacity: 0.8,
          mask: { texture: mask128, widthPx: 128, heightPx: 128, featherRadiusPx: 4 },
        },
      ],
    });
    expect(compositor.getStats().lastLayerDrawCount).toBe(2);
    const layerPipe = mock.createdPipelines.find(
      (p) =>
        (p.fragment as { targets?: Array<{ blend?: unknown }> } | undefined)?.targets?.[0]
          ?.blend !== undefined,
    );
    expect(layerPipe).toBeDefined();

    // Verify 512-byte dynamic offset alignment on layer draws.
    const layerOffsets = mock.draws
      .filter((d) => d.dynamicOffsets.length === 1 && d.vertexCount === 6)
      .map((d) => d.dynamicOffsets[0]);
    expect(layerOffsets).toEqual([0, 512]);

    // Racing dispose() during pending recover() must leave compositor disposed.
    const mock2 = createMockCompositorDevice();
    const recPromise = compositor.recover(mock2.device);
    compositor.dispose();
    await recPromise;
    expect(compositor.getStats().state).toBe("disposed");
    expect(mock2.counters.createRenderPipeline).toBe(0);
  });
});
