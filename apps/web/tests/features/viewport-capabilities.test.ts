import {
  type CapabilityBlockingReason,
  type CapabilityWarningCode,
  routeCapabilities,
} from "@muejam/media-engine/capabilities";
import { describe, expect, it } from "vitest";
import {
  BLOCKING_REASON_COPY,
  WARNING_CODE_COPY,
} from "../../src/features/viewport/capability-fallback";

const ALL_BLOCKERS: readonly CapabilityBlockingReason[] = [
  "WEBGPU_UNSUPPORTED",
  "OFFSCREEN_CANVAS_UNSUPPORTED",
  "VIDEO_FRAME_UNSUPPORTED",
  "H264_DECODE_UNSUPPORTED",
  "AUDIO_WORKLET_UNSUPPORTED",
];

const ALL_WARNINGS: readonly CapabilityWarningCode[] = [
  "SOFTWARE_WEBGPU_ADAPTER",
  "UNSUPPORTED_H264_FALLBACK_WEBM",
  "NO_LOCAL_EXPORT_PIPELINE",
  "NO_LOCAL_AUDIO_DECODER",
  "NON_ISOLATED_MESSAGE_PORT",
  "OPFS_UNAVAILABLE",
  "LOW_OPFS_QUOTA_LRU",
];

describe("T-011 capability fallback and warning copy", () => {
  it("provides honest actionable copy for every blocking reason and warning code", () => {
    for (const reason of ALL_BLOCKERS) {
      expect(BLOCKING_REASON_COPY[reason].length).toBeGreaterThan(20);
    }
    for (const code of ALL_WARNINGS) {
      expect(WARNING_CODE_COPY[code].length).toBeGreaterThan(20);
    }
  });

  it("blocks unsupported WebGPU and flags software/non-isolated warnings cleanly", () => {
    const blocked = routeCapabilities({
      webgpu: {
        supported: false,
        isFallbackAdapter: false,
        vendor: null,
        architecture: null,
        maxBufferSizeBytes: 0,
        maxTextureDimension2DPx: 0,
      },
      mediaGlobals: { hasOffscreenCanvas: true, hasVideoFrame: true },
      codecs: {
        decode: { h264: true, hevc: false, vp9: true, av1: false, aac: true, opus: true },
        encode: { h264Proxy720p: true, h264Export1080p: true, vp9: true, aac: true, opus: true },
      },
      audio: {
        hasAudioWorklet: true,
        hasAudioContext: true,
        crossOriginIsolated: true,
        hasSharedArrayBuffer: true,
      },
      storage: { opfsAvailable: true, freeStorageBytes: 10 * 1024 ** 3, isLowQuota: false },
      deviceMemoryGiB: 8,
      isMobileLike: false,
    });
    expect(blocked.canRunStudio).toBe(false);
    expect(blocked.blockingReasons).toContain("WEBGPU_UNSUPPORTED");

    const degraded = routeCapabilities({
      webgpu: {
        supported: true,
        isFallbackAdapter: true,
        vendor: "swiftshader",
        architecture: null,
        maxBufferSizeBytes: 256 * 1024 ** 2,
        maxTextureDimension2DPx: 8192,
      },
      mediaGlobals: { hasOffscreenCanvas: true, hasVideoFrame: true },
      codecs: {
        decode: { h264: true, hevc: false, vp9: true, av1: false, aac: true, opus: true },
        encode: { h264Proxy720p: true, h264Export1080p: true, vp9: true, aac: true, opus: true },
      },
      audio: {
        hasAudioWorklet: true,
        hasAudioContext: true,
        crossOriginIsolated: false,
        hasSharedArrayBuffer: false,
      },
      storage: { opfsAvailable: false, freeStorageBytes: null, isLowQuota: false },
      deviceMemoryGiB: 8,
      isMobileLike: false,
    });
    expect(degraded.canRunStudio).toBe(true);
    expect(degraded.warnings).toContain("SOFTWARE_WEBGPU_ADAPTER");
    expect(degraded.warnings).toContain("NON_ISOLATED_MESSAGE_PORT");
    expect(degraded.warnings).toContain("OPFS_UNAVAILABLE");
  });
});
