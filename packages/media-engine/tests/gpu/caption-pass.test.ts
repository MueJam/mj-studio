import { describe, expect, it } from "vitest";
import { CaptionRenderPass, validateCaptionFlatBuffer } from "../../src/gpu/caption-pass";
import { CAPTION_HEADER_FLOATS, CAPTION_QUAD_FLOATS, MAX_CAPTION_QUADS } from "../../src/gpu/types";
import { createMockCompositorDevice } from "./mock-gpu-device";

function makeCaptionBuffer(
  quadCount: number,
  atlasDirtyRev: number,
  atlasW = 32,
  atlasH = 32,
): Float32Array {
  const buf = new Float32Array(CAPTION_HEADER_FLOATS + quadCount * CAPTION_QUAD_FLOATS);
  buf[0] = quadCount;
  buf[1] = 10;
  buf[2] = 20;
  buf[3] = 200;
  buf[4] = 80;
  buf[5] = 1;
  buf[6] = atlasDirtyRev;
  buf[7] = atlasW;
  buf[8] = atlasH;
  for (let i = 0; i < quadCount; i += 1) {
    const base = CAPTION_HEADER_FLOATS + i * CAPTION_QUAD_FLOATS;
    buf[base + 0] = 10 + i * 16;
    buf[base + 1] = 20;
    buf[base + 2] = 14;
    buf[base + 3] = 24;
    buf[base + 4] = 0;
    buf[base + 5] = 0;
    buf[base + 6] = 0.5;
    buf[base + 7] = 0.5;
    buf[base + 8] = i === 0 ? 0 : 1; // 0 = MSDF, 1 = Emoji RGBA
    buf[base + 9] = i % 3; // Inactive / Active / Spoken
    buf[base + 10] = 4.0;
    buf[base + 11] = 0;
  }
  return buf;
}

describe("CaptionRenderPass (T-009 9+12*N ABI & lazy atlas upload)", () => {
  it("validates flat buffer bounds and rejects malformed/overflowing headers", () => {
    expect(validateCaptionFlatBuffer(makeCaptionBuffer(2, 1)).quadCount).toBe(2);
    expect(() => validateCaptionFlatBuffer(new Float32Array(4))).toThrow(RangeError);

    const badCount = makeCaptionBuffer(1, 1);
    badCount[0] = 1.5;
    expect(() => validateCaptionFlatBuffer(badCount)).toThrow(RangeError);

    const overCap = new Float32Array(CAPTION_HEADER_FLOATS);
    overCap[0] = MAX_CAPTION_QUADS + 1;
    expect(() => validateCaptionFlatBuffer(overCap)).toThrow(RangeError);

    const truncated = new Float32Array(CAPTION_HEADER_FLOATS + 5);
    truncated[0] = 1;
    expect(() => validateCaptionFlatBuffer(truncated)).toThrow(RangeError);
  });

  it("pads 32x32 atlas rows to 256 bytes, skips redundant dirtyRev uploads, and reuses bind groups", () => {
    const mock = createMockCompositorDevice();
    const pass = new CaptionRenderPass(mock.device, "rgba8unorm");
    const glyphAtlas = {
      widthPx: 32,
      heightPx: 32,
      dirtyRev: 3,
      rgba: new Uint8Array(32 * 32 * 4).fill(180),
    };
    const emojiAtlas = {
      widthPx: 32,
      heightPx: 32,
      dirtyRev: 1,
      rgba: new Uint8Array(32 * 32 * 4).fill(220),
    };
    const flat = makeCaptionBuffer(2, 3, 32, 32);

    const enc1 = mock.device.createCommandEncoder();
    const rp1 = enc1.beginRenderPass({
      colorAttachments: [{ view: {}, loadOp: "load", storeOp: "store" }],
    });
    pass.beginFrame();
    const count1 = pass.render(
      rp1,
      { flatBuffer: flat, glyphAtlas, emojiAtlas, outlineWidthPx: 2.5 },
      1920,
      1080,
    );
    rp1.end();
    pass.endFrame();
    expect(count1).toBe(2);
    // Both 32x32 uploads must be padded to 256 bytesPerRow.
    expect(mock.textureWrites).toHaveLength(2);
    expect(mock.textureWrites[0]?.bytesPerRow).toBe(256);
    expect(mock.textureWrites[1]?.bytesPerRow).toBe(256);

    const steadyBindGroups = mock.counters.createBindGroup;
    const steadyWrites = mock.counters.writeTexture;
    const steadyBuffers = mock.counters.createBuffer;
    const enc2 = mock.device.createCommandEncoder();
    const rp2 = enc2.beginRenderPass({
      colorAttachments: [{ view: {}, loadOp: "load", storeOp: "store" }],
    });
    pass.beginFrame();
    pass.render(rp2, { flatBuffer: flat, glyphAtlas, emojiAtlas, outlineWidthPx: 2.5 }, 1920, 1080);
    rp2.end();
    pass.endFrame();

    expect(mock.counters.writeTexture).toBe(steadyWrites);
    expect(mock.counters.createBindGroup).toBe(steadyBindGroups);
    expect(mock.counters.createBuffer).toBe(steadyBuffers);

    // Multi-caption frame assigns distinct dynamic uniform offsets and firstInstance offsets.
    mock.resetPerFrameTracking();
    const encMulti = mock.device.createCommandEncoder();
    const rpMulti = encMulti.beginRenderPass({
      colorAttachments: [{ view: {}, loadOp: "load", storeOp: "store" }],
    });
    pass.beginFrame();
    pass.render(rpMulti, { flatBuffer: flat, glyphAtlas, emojiAtlas }, 1920, 1080);
    pass.render(
      rpMulti,
      { flatBuffer: makeCaptionBuffer(1, 3, 32, 32), glyphAtlas, emojiAtlas },
      1920,
      1080,
    );
    rpMulti.end();
    pass.endFrame();
    expect(mock.draws).toHaveLength(2);
    expect(mock.draws[0]?.dynamicOffsets).toEqual([0]);
    expect(mock.draws[0]?.firstInstance).toBe(0);
    expect(mock.draws[1]?.dynamicOffsets).toEqual([256]);
    expect(mock.draws[1]?.firstInstance).toBe(2);

    // Verify caption pipeline includes instance vertex buffers and premultiplied blend state.
    const capPipe = mock.createdPipelines[0];
    expect((capPipe?.vertex as { buffers?: unknown[] } | undefined)?.buffers).toHaveLength(1);
    expect(
      (capPipe?.fragment as { targets?: Array<{ blend?: unknown }> } | undefined)?.targets?.[0]
        ?.blend,
    ).toBeDefined();

    // Zero quads emits zero draw calls.
    const emptyFlat = makeCaptionBuffer(0, 3, 32, 32);
    const drawBefore = mock.counters.drawCalls;
    const enc3 = mock.device.createCommandEncoder();
    const rp3 = enc3.beginRenderPass({
      colorAttachments: [{ view: {}, loadOp: "load", storeOp: "store" }],
    });
    expect(pass.render(rp3, { flatBuffer: emptyFlat }, 1920, 1080)).toBe(0);
    rp3.end();
    expect(mock.counters.drawCalls).toBe(drawBefore);

    pass.dispose();
  });

  it("resets dirtyRev trackers on invalidateDeviceResources so next render re-uploads cleanly", () => {
    const mock = createMockCompositorDevice();
    const pass = new CaptionRenderPass(mock.device, "rgba8unorm");
    const atlas = {
      widthPx: 32,
      heightPx: 32,
      dirtyRev: 1,
      rgba: new Uint8Array(32 * 32 * 4).fill(128),
    };
    const flat = makeCaptionBuffer(1, 1, 32, 32);

    const enc1 = mock.device.createCommandEncoder();
    const rp1 = enc1.beginRenderPass({
      colorAttachments: [{ view: {}, loadOp: "load", storeOp: "store" }],
    });
    pass.render(rp1, { flatBuffer: flat, glyphAtlas: atlas }, 1920, 1080);
    rp1.end();
    expect(pass.getUploadedDirtyRevs().glyphDirtyRev).toBe(1);

    pass.invalidateDeviceResources();
    expect(pass.getUploadedDirtyRevs().glyphDirtyRev).toBe(-1);

    const mock2 = createMockCompositorDevice();
    pass.rebindDevice(mock2.device);
    const enc2 = mock2.device.createCommandEncoder();
    const rp2 = enc2.beginRenderPass({
      colorAttachments: [{ view: {}, loadOp: "load", storeOp: "store" }],
    });
    pass.render(rp2, { flatBuffer: flat, glyphAtlas: atlas }, 1920, 1080);
    rp2.end();
    expect(mock2.counters.writeTexture).toBe(1);
    pass.dispose();
  });
});
