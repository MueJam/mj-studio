import {
  type CapabilityBlockingReason,
  routeCapabilities,
} from "@muejam/media-engine/capabilities";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StudioCapabilityFallback } from "../../../src/modules/studio/route/studio-capability-fallback";
import { getStudioCopy } from "../../../src/modules/studio/runtime-bridge/studio-copy";

const ALL_BLOCKERS: readonly CapabilityBlockingReason[] = [
  "WEBGPU_UNSUPPORTED",
  "OFFSCREEN_CANVAS_UNSUPPORTED",
  "VIDEO_FRAME_UNSUPPORTED",
  "H264_DECODE_UNSUPPORTED",
  "AUDIO_WORKLET_UNSUPPORTED",
];

describe("T-011 / T-069 localized AR/EN capability fallback and routing", () => {
  it("provides native AR and EN copy for every blocking reason", () => {
    for (const locale of ["en", "ar"] as const) {
      const copy = getStudioCopy(locale);
      for (const reason of ALL_BLOCKERS) {
        expect(copy.blockingReasons[reason].length).toBeGreaterThan(15);
      }
    }
  });

  it("blocks unsupported WebGPU and renders localized blocking and banner states", () => {
    const blocked = routeCapabilities({
      webgpu: {
        supported: false,
        isFallbackAdapter: false,
        vendor: null,
        architecture: null,
        maxBufferSizeBytes: 0,
        maxTextureDimension2DPx: 0,
      },
      mediaGlobals: { hasOffscreenCanvas: false, hasVideoFrame: false },
      codecs: {
        decode: { h264: false, hevc: false, vp9: false, av1: false, aac: false, opus: false },
        encode: {
          h264Proxy720p: false,
          h264Export1080p: false,
          vp9: false,
          aac: false,
          opus: false,
        },
      },
      audio: {
        hasAudioWorklet: false,
        hasAudioContext: false,
        crossOriginIsolated: false,
        hasSharedArrayBuffer: false,
      },
      storage: { opfsAvailable: false, freeStorageBytes: null, isLowQuota: false },
      deviceMemoryGiB: 4,
      isMobileLike: true,
    });
    expect(blocked.canRunStudio).toBe(false);
    expect(blocked.blockingReasons).toContain("WEBGPU_UNSUPPORTED");

    const enHtml = renderToStaticMarkup(
      createElement(StudioCapabilityFallback, {
        locale: "en",
        decision: blocked,
        crossOriginIsolated: false,
        variant: "blocking",
      }),
    );
    expect(enHtml).toContain('data-testid="capability-fallback"');
    expect(enHtml).toContain("WebGPU graphics acceleration is unavailable in this browser.");
    expect(enHtml).not.toContain("WEBGPU_UNSUPPORTED");
    expect(enHtml).toContain("Cross-origin isolation: Inactive");
    expect(enHtml).toContain('data-testid="go-site"');

    const arBanner = renderToStaticMarkup(
      createElement(StudioCapabilityFallback, {
        locale: "ar",
        decision: blocked,
        crossOriginIsolated: true,
        variant: "banner",
      }),
    );
    expect(arBanner).toContain("تسريع الوسائط محدود");
    expect(arBanner).toContain("تسريع الرسومات WebGPU غير متاح في هذا المتصفح.");
    expect(arBanner).not.toContain("WEBGPU_UNSUPPORTED");
  });
});
