import { describe, expect, it } from "vitest";
import { routeCapabilities } from "../../src/capabilities/fallback-router";
import type { BrowserCapabilityReport } from "../../src/capabilities/types";

const MIB_BYTES = 1024 * 1024;
const GIB_BYTES = 1024 * MIB_BYTES;

type ReportOverrides = {
  webgpu?: Partial<BrowserCapabilityReport["webgpu"]>;
  mediaGlobals?: Partial<BrowserCapabilityReport["mediaGlobals"]>;
  codecs?: {
    decode?: Partial<BrowserCapabilityReport["codecs"]["decode"]>;
    encode?: Partial<BrowserCapabilityReport["codecs"]["encode"]>;
  };
  audio?: Partial<BrowserCapabilityReport["audio"]>;
  storage?: Partial<BrowserCapabilityReport["storage"]>;
  deviceMemoryGiB?: number | null;
  isMobileLike?: boolean;
};

function makeBaselineReport(overrides: ReportOverrides = {}): BrowserCapabilityReport {
  return {
    webgpu: {
      supported: true,
      isFallbackAdapter: false,
      vendor: "nvidia",
      architecture: "ampere",
      maxBufferSizeBytes: 1 * GIB_BYTES,
      maxTextureDimension2DPx: 8192,
      ...overrides.webgpu,
    },
    mediaGlobals: {
      hasOffscreenCanvas: true,
      hasVideoFrame: true,
      ...overrides.mediaGlobals,
    },
    codecs: {
      decode: {
        h264: true,
        hevc: true,
        vp9: true,
        av1: true,
        aac: true,
        opus: true,
        ...overrides.codecs?.decode,
      },
      encode: {
        h264Proxy720p: true,
        h264Export1080p: true,
        vp9: true,
        aac: true,
        opus: true,
        ...overrides.codecs?.encode,
      },
    },
    audio: {
      hasAudioWorklet: true,
      hasAudioContext: true,
      crossOriginIsolated: true,
      hasSharedArrayBuffer: true,
      ...overrides.audio,
    },
    storage: {
      opfsAvailable: true,
      freeStorageBytes: 16 * GIB_BYTES,
      isLowQuota: false,
      ...overrides.storage,
    },
    deviceMemoryGiB: overrides.deviceMemoryGiB === undefined ? 8 : overrides.deviceMemoryGiB,
    isMobileLike: overrides.isMobileLike ?? false,
  };
}

describe("routeCapabilities", () => {
  it("routes high-end Chromium 8 GiB clamp and Firefox/Safari null memory to 512 MiB with zero warnings", () => {
    const chromiumDecision = routeCapabilities(makeBaselineReport({ deviceMemoryGiB: 8 }));
    expect(chromiumDecision).toEqual({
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

    const firefoxSafariDecision = routeCapabilities(
      makeBaselineReport({
        deviceMemoryGiB: null,
        webgpu: {
          maxBufferSizeBytes: 512 * MIB_BYTES,
          maxTextureDimension2DPx: 8192,
        },
      }),
    );
    expect(firefoxSafariDecision.canRunStudio).toBe(true);
    expect(firefoxSafariDecision.texturePoolLimitMiB).toBe(512);
    expect(firefoxSafariDecision.warnings).toEqual([]);
  });

  it("selects 256 MiB for mid-tier desktop and 128 MiB for mobile, <=4 GiB, low buffer, or software adapters", () => {
    const midMemoryDesktop = routeCapabilities(makeBaselineReport({ deviceMemoryGiB: 6 }));
    expect(midMemoryDesktop.texturePoolLimitMiB).toBe(256);
    expect(midMemoryDesktop.warnings).toEqual([]);

    const smallTextureDesktop = routeCapabilities(
      makeBaselineReport({
        deviceMemoryGiB: 8,
        webgpu: {
          maxBufferSizeBytes: 512 * MIB_BYTES,
          maxTextureDimension2DPx: 4096,
        },
      }),
    );
    expect(smallTextureDesktop.texturePoolLimitMiB).toBe(256);

    const mobileDecision = routeCapabilities(makeBaselineReport({ isMobileLike: true }));
    expect(mobileDecision.texturePoolLimitMiB).toBe(128);
    expect(mobileDecision.warnings).toEqual([]);

    const lowRamDecision = routeCapabilities(makeBaselineReport({ deviceMemoryGiB: 4 }));
    expect(lowRamDecision.texturePoolLimitMiB).toBe(128);

    const smallBufferDecision = routeCapabilities(
      makeBaselineReport({ webgpu: { maxBufferSizeBytes: 128 * MIB_BYTES } }),
    );
    expect(smallBufferDecision.texturePoolLimitMiB).toBe(128);

    const softwareAdapterDecision = routeCapabilities(
      makeBaselineReport({ webgpu: { isFallbackAdapter: true } }),
    );
    expect(softwareAdapterDecision.texturePoolLimitMiB).toBe(128);
    expect(softwareAdapterDecision.warnings).toContain("SOFTWARE_WEBGPU_ADAPTER");
  });

  it("keeps local-720p-h264 proxy when h264Proxy720p is available without AAC and falls back to webcodecs-webm", () => {
    const linuxDecision = routeCapabilities(
      makeBaselineReport({
        codecs: {
          encode: {
            h264Proxy720p: true,
            h264Export1080p: false,
            aac: false,
            vp9: true,
            opus: true,
          },
        },
      }),
    );
    expect(linuxDecision.proxyIngest).toBe("local-720p-h264");
    expect(linuxDecision.exportPipeline).toBe("webcodecs-webm");
    expect(linuxDecision.warnings).toEqual(["UNSUPPORTED_H264_FALLBACK_WEBM"]);

    const h264WithoutAacDecision = routeCapabilities(
      makeBaselineReport({
        codecs: {
          encode: {
            h264Proxy720p: true,
            h264Export1080p: true,
            aac: false,
            vp9: true,
            opus: true,
          },
        },
      }),
    );
    expect(h264WithoutAacDecision.proxyIngest).toBe("local-720p-h264");
    expect(h264WithoutAacDecision.exportPipeline).toBe("webcodecs-webm");
    expect(h264WithoutAacDecision.warnings).toEqual(["UNSUPPORTED_H264_FALLBACK_WEBM"]);

    const noOpfsProxyDecision = routeCapabilities(
      makeBaselineReport({
        storage: { opfsAvailable: false },
      }),
    );
    expect(noOpfsProxyDecision.proxyIngest).toBe("skip-or-cloud");
  });

  it("falls back to cloud-render-p1 with NO_LOCAL_EXPORT_PIPELINE and NO_LOCAL_AUDIO_DECODER when codecs are missing", () => {
    const noLocalExportDecision = routeCapabilities(
      makeBaselineReport({
        codecs: {
          decode: { aac: false, opus: false },
          encode: {
            h264Proxy720p: false,
            h264Export1080p: false,
            vp9: false,
            aac: false,
            opus: false,
          },
        },
      }),
    );
    expect(noLocalExportDecision.canRunStudio).toBe(true);
    expect(noLocalExportDecision.proxyIngest).toBe("skip-or-cloud");
    expect(noLocalExportDecision.exportPipeline).toBe("cloud-render-p1");
    expect(noLocalExportDecision.warnings).toContain("NO_LOCAL_EXPORT_PIPELINE");
    expect(noLocalExportDecision.warnings).toContain("NO_LOCAL_AUDIO_DECODER");
  });

  it("routes non-isolated audio to message-port-chunks without blocking and missing AudioWorklet/Context to audio-unavailable", () => {
    const nonIsolatedDecision = routeCapabilities(
      makeBaselineReport({
        audio: {
          hasAudioWorklet: true,
          hasAudioContext: true,
          crossOriginIsolated: false,
          hasSharedArrayBuffer: true,
        },
      }),
    );
    expect(nonIsolatedDecision.canRunStudio).toBe(true);
    expect(nonIsolatedDecision.audioTransport).toBe("message-port-chunks");
    expect(nonIsolatedDecision.playheadClock).toBe("raf-interpolated");
    expect(nonIsolatedDecision.warnings).toEqual(["NON_ISOLATED_MESSAGE_PORT"]);

    const noSabDecision = routeCapabilities(
      makeBaselineReport({
        audio: {
          hasAudioWorklet: true,
          hasAudioContext: true,
          crossOriginIsolated: true,
          hasSharedArrayBuffer: false,
        },
      }),
    );
    expect(noSabDecision.audioTransport).toBe("message-port-chunks");
    expect(noSabDecision.playheadClock).toBe("raf-interpolated");
    expect(noSabDecision.warnings).toEqual(["NON_ISOLATED_MESSAGE_PORT"]);

    const missingWorkletDecision = routeCapabilities(
      makeBaselineReport({
        audio: {
          hasAudioWorklet: false,
          hasAudioContext: true,
          crossOriginIsolated: false,
          hasSharedArrayBuffer: false,
        },
      }),
    );
    expect(missingWorkletDecision.canRunStudio).toBe(false);
    expect(missingWorkletDecision.blockingReasons).toEqual(["AUDIO_WORKLET_UNSUPPORTED"]);
    expect(missingWorkletDecision.audioTransport).toBe("audio-unavailable");
    expect(missingWorkletDecision.playheadClock).toBe("raf-interpolated");
    expect(missingWorkletDecision.warnings).not.toContain("NON_ISOLATED_MESSAGE_PORT");

    const missingContextDecision = routeCapabilities(
      makeBaselineReport({
        audio: {
          hasAudioWorklet: true,
          hasAudioContext: false,
          crossOriginIsolated: false,
          hasSharedArrayBuffer: false,
        },
      }),
    );
    expect(missingContextDecision.canRunStudio).toBe(false);
    expect(missingContextDecision.blockingReasons).toEqual(["AUDIO_WORKLET_UNSUPPORTED"]);
    expect(missingContextDecision.audioTransport).toBe("audio-unavailable");
    expect(missingContextDecision.warnings).not.toContain("NON_ISOLATED_MESSAGE_PORT");
  });

  it("selects storage strategies for OPFS unavailable, low quota, and healthy OPFS", () => {
    const noOpfsDecision = routeCapabilities(
      makeBaselineReport({ storage: { opfsAvailable: false, isLowQuota: true } }),
    );
    expect(noOpfsDecision.storageStrategy).toBe("r2-range-only");
    expect(noOpfsDecision.warnings).toContain("OPFS_UNAVAILABLE");
    expect(noOpfsDecision.warnings).not.toContain("LOW_OPFS_QUOTA_LRU");

    const lowQuotaDecision = routeCapabilities(
      makeBaselineReport({ storage: { opfsAvailable: true, isLowQuota: true } }),
    );
    expect(lowQuotaDecision.storageStrategy).toBe("opfs-lru-evict-and-r2-range");
    expect(lowQuotaDecision.warnings).toEqual(["LOW_OPFS_QUOTA_LRU"]);
  });

  it("collects all 5 hard blocking reasons independently and together", () => {
    const allBlocked = routeCapabilities(
      makeBaselineReport({
        webgpu: { supported: false, isFallbackAdapter: true },
        mediaGlobals: { hasOffscreenCanvas: false, hasVideoFrame: false },
        codecs: { decode: { h264: false } },
        audio: { hasAudioWorklet: false, hasAudioContext: false },
      }),
    );
    expect(allBlocked.canRunStudio).toBe(false);
    expect(allBlocked.texturePoolLimitMiB).toBe(128);
    expect(allBlocked.warnings).not.toContain("SOFTWARE_WEBGPU_ADAPTER");
    expect(allBlocked.blockingReasons).toEqual([
      "WEBGPU_UNSUPPORTED",
      "OFFSCREEN_CANVAS_UNSUPPORTED",
      "VIDEO_FRAME_UNSUPPORTED",
      "H264_DECODE_UNSUPPORTED",
      "AUDIO_WORKLET_UNSUPPORTED",
    ]);

    expect(
      routeCapabilities(makeBaselineReport({ webgpu: { supported: false } })).blockingReasons,
    ).toEqual(["WEBGPU_UNSUPPORTED"]);
    expect(
      routeCapabilities(makeBaselineReport({ mediaGlobals: { hasOffscreenCanvas: false } }))
        .blockingReasons,
    ).toEqual(["OFFSCREEN_CANVAS_UNSUPPORTED"]);
    expect(
      routeCapabilities(makeBaselineReport({ mediaGlobals: { hasVideoFrame: false } }))
        .blockingReasons,
    ).toEqual(["VIDEO_FRAME_UNSUPPORTED"]);
    expect(
      routeCapabilities(makeBaselineReport({ codecs: { decode: { h264: false } } }))
        .blockingReasons,
    ).toEqual(["H264_DECODE_UNSUPPORTED"]);
  });
});
