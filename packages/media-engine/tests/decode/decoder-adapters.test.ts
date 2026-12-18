import type { InputVideoTrack } from "mediabunny";
import { describe, expect, it, vi } from "vitest";
import {
  createBrowserWebCodecsDecoderFactory,
  createBrowserWebGpuDevicePort,
  createMediabunnyPacketSliceReader,
  createSeekState,
  waitForDecodeDrain,
} from "../../src/decode/decoder-adapters";
import type { IEncodedPacketChunk, IVideoDecoderPort } from "../../src/decode/types";
import {
  DEFAULT_DECODE_DRAIN_TIMEOUT_MS,
  MAX_INTRA_GOP_FORWARD_PACKETS,
  MAX_REORDER_LOOKAHEAD_PACKETS,
} from "../../src/decode/video-decoder-session";

describe("decoder-adapters & session constants", () => {
  it("exports required decode session constants", () => {
    expect(MAX_INTRA_GOP_FORWARD_PACKETS).toBe(64);
    expect(MAX_REORDER_LOOKAHEAD_PACKETS).toBe(16);
    expect(DEFAULT_DECODE_DRAIN_TIMEOUT_MS).toBe(2_000);
  });

  it("createMediabunnyPacketSliceReader uses getKeyPacket(ts + 1e-6, { verifyKeyPackets: true }) and getNextPacket cursor", async () => {
    const pkt0 = {
      data: new Uint8Array([1, 2]),
      type: "key" as const,
      timestamp: 1.0,
      duration: 0.033,
    };
    const pkt1 = {
      data: new Uint8Array([3, 4]),
      type: "delta" as const,
      timestamp: 1.033,
      duration: 0.033,
    };
    const fakeSink = {
      getKeyPacket: vi.fn(async () => pkt0 as never),
      getNextPacket: vi.fn(async (p: unknown) => (p === pkt0 ? (pkt1 as never) : null)),
    };
    const reader = createMediabunnyPacketSliceReader({} as InputVideoTrack, () => fakeSink);

    const first: IEncodedPacketChunk[] = [];
    for await (const c of reader.readPacketSlice({
      keyframePtsSec: 1.0,
      startDecodeIndex: 30,
      targetDecodeIndex: 31,
      maxPackets: 2,
    })) {
      first.push(c);
    }
    expect(fakeSink.getKeyPacket).toHaveBeenCalledWith(1.0 + 1e-6, { verifyKeyPackets: true });
    expect(first).toHaveLength(2);
    expect(first[0]?.decodeIndex).toBe(30);
    expect(first[1]?.timestampUs).toBe(1_033_000);
    if (first[0]) first[0].data[0] = 99;
    expect(pkt0.data[0]).toBe(1);

    const resumed: IEncodedPacketChunk[] = [];
    for await (const c of reader.readPacketSlice({
      keyframePtsSec: 1.0,
      startDecodeIndex: 31,
      targetDecodeIndex: 31,
      maxPackets: 2,
      resumeFromCursor: pkt0,
    })) {
      resumed.push(c);
    }
    expect(fakeSink.getNextPacket).toHaveBeenCalledWith(pkt0);
    expect(resumed[0]?.cursorToken).toBe(pkt1);
  });

  it("createBrowserWebCodecsDecoderFactory wraps global VideoDecoder and EncodedVideoChunk", () => {
    const mockDec = {
      state: "unconfigured",
      decodeQueueSize: 0,
      configure: vi.fn(),
      decode: vi.fn(),
      flush: vi.fn(async () => {}),
      reset: vi.fn(),
      close: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal(
      "VideoDecoder",
      vi.fn(() => mockDec),
    );
    vi.stubGlobal(
      "EncodedVideoChunk",
      vi.fn((init: unknown) => ({ init })),
    );
    try {
      const port = createBrowserWebCodecsDecoderFactory()({ output: vi.fn(), error: vi.fn() });
      port.configure({ codec: "avc1.42E01E" });
      port.decode({
        data: new Uint8Array([9]),
        type: "key",
        timestampUs: 1000,
        durationUs: 33333,
        decodeIndex: 0,
      });
      expect(mockDec.configure).toHaveBeenCalledWith({ codec: "avc1.42E01E" });
      expect(mockDec.decode).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("createBrowserWebGpuDevicePort validates shape and preserves device method binding", () => {
    const rawDevice = {
      createTexture: vi.fn(function (this: unknown) {
        expect(this).toBe(rawDevice);
        return {
          width: 1920,
          height: 1080,
          format: "rgba8unorm",
          createView: vi.fn(),
          destroy: vi.fn(),
        };
      }),
      importExternalTexture: vi.fn(() => ({})),
      createShaderModule: vi.fn(() => ({})),
      createSampler: vi.fn(() => ({})),
      createRenderPipeline: vi.fn(() => ({})),
      createBindGroup: vi.fn(() => ({})),
      createCommandEncoder: vi.fn(() => ({ beginRenderPass: vi.fn(), finish: vi.fn() })),
      queue: { submit: vi.fn() },
    };
    const port = createBrowserWebGpuDevicePort(rawDevice);
    expect(
      port.createTexture({ size: { width: 4, height: 4 }, format: "rgba8unorm", usage: 1 }).width,
    ).toBe(1920);
    expect(() => createBrowserWebGpuDevicePort(null)).toThrow(TypeError);
  });

  it("waitForDecodeDrain times out cleanly and removes dequeue listener", async () => {
    const listeners = new Set<() => void>();
    const decoder: IVideoDecoderPort = {
      state: "configured",
      decodeQueueSize: 2,
      configure: vi.fn(),
      decode: vi.fn(),
      flush: vi.fn(async () => {}),
      reset: vi.fn(),
      close: vi.fn(),
      addEventListener: vi.fn((_t, l) => listeners.add(l)),
      removeEventListener: vi.fn((_t, l) => listeners.delete(l)),
    };
    const seek = createSeekState({
      generation: 1,
      cacheKey: { assetSha256: "a", variant: "master", ptsFlicks: 0, format: "rgba8unorm" },
      targetIdx: 0,
      keyframeIdx: 0,
      keyframePtsSec: 0,
      matchedPtsFlicks: 0,
      startMs: 0,
    });
    await expect(waitForDecodeDrain(decoder, seek, 15)).rejects.toThrow("timed out after 15ms");
    expect(listeners.size).toBe(0);
  });
});
