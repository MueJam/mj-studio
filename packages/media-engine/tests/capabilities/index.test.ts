import { afterEach, describe, expect, it, vi } from "vitest";
import { detectAndRouteCapabilities } from "../../src/capabilities";

const GIB_BYTES = 1024 * 1024 * 1024;

describe("detectAndRouteCapabilities", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("wires createBrowserCapabilityEnvironment, probeBrowserCapabilities, and routeCapabilities end-to-end", async () => {
    vi.stubGlobal("OffscreenCanvas", class {});
    vi.stubGlobal("VideoFrame", class {});
    vi.stubGlobal("AudioWorkletNode", class {});
    vi.stubGlobal("AudioContext", class {});
    vi.stubGlobal("SharedArrayBuffer", ArrayBuffer);
    vi.stubGlobal("crossOriginIsolated", true);
    vi.stubGlobal("VideoDecoder", { isConfigSupported: async () => ({ supported: true }) });
    vi.stubGlobal("VideoEncoder", { isConfigSupported: async () => ({ supported: true }) });
    vi.stubGlobal("AudioDecoder", { isConfigSupported: async () => ({ supported: true }) });
    vi.stubGlobal("AudioEncoder", { isConfigSupported: async () => ({ supported: true }) });
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      deviceMemory: 8,
      gpu: {
        requestAdapter: async () => ({
          info: { isFallbackAdapter: false, vendor: "nvidia", architecture: "ada" },
          limits: { maxBufferSize: GIB_BYTES, maxTextureDimension2D: 16_384 },
        }),
      },
      storage: {
        getDirectory: async () => ({}),
        estimate: async () => ({ quota: 12 * GIB_BYTES, usage: 2 * GIB_BYTES }),
      },
    });

    const { report, decision } = await detectAndRouteCapabilities();

    expect(report.webgpu.vendor).toBe("nvidia");
    expect(decision).toEqual({
      canRunStudio: true,
      blockingReasons: [],
      texturePoolLimitMiB: 512,
      exportPipeline: "webcodecs-mp4",
      proxyIngest: "local-720p-h264",
      audioTransport: "sab-ring",
      playheadClock: "sab-atomic",
      storageStrategy: "opfs-local-first",
      warnings: [],
    });
  });
});
