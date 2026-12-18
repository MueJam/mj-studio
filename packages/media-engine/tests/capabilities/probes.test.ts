import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrowserCapabilityEnvironment } from "../../src/capabilities/browser-env";
import {
  DEFAULT_PROBE_TIMEOUT_MS,
  probeBrowserCapabilities,
  withTimeout,
} from "../../src/capabilities/probes";
import type { ICapabilityEnvironment, WebGpuAdapterLike } from "../../src/capabilities/types";

const GIB_BYTES = 1024 * 1024 * 1024;

function createFullHardwareEnv(
  overrides: Partial<ICapabilityEnvironment> = {},
): ICapabilityEnvironment {
  const adapter: WebGpuAdapterLike = {
    info: {
      isFallbackAdapter: false,
      vendor: "apple",
      architecture: "metal-3",
    },
    limits: {
      maxBufferSize: GIB_BYTES,
      maxTextureDimension2D: 16_384,
    },
  };

  return {
    requestWebGpuAdapter: async () => adapter,
    hasOffscreenCanvas: true,
    hasVideoFrame: true,
    isVideoDecodeSupported: async () => ({ supported: true }),
    isVideoEncodeSupported: async () => ({ supported: true }),
    isAudioDecodeSupported: async () => ({ supported: true }),
    isAudioEncodeSupported: async () => ({ supported: true }),
    hasAudioWorklet: true,
    hasAudioContext: true,
    crossOriginIsolated: true,
    hasSharedArrayBuffer: true,
    getOpfsDirectory: async () => ({ name: "root" }),
    estimateStorage: async () => ({ quota: 10 * GIB_BYTES, usage: 2 * GIB_BYTES }),
    deviceMemoryGiB: 8,
    isMobileLike: false,
    ...overrides,
  };
}

describe("withTimeout", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("resolves fast promises and clears timers leaving zero active timers", async () => {
    vi.useFakeTimers();

    const result = await withTimeout(Promise.resolve("ok"), 1_000, "fallback");

    expect(result).toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("returns fallback on timeout, clears timers, and ignores late post-timeout rejections", async () => {
    vi.useFakeTimers();
    let rejectSlow: ((reason?: unknown) => void) | undefined;
    const slowPromise = new Promise<string>((_resolve, reject) => {
      rejectSlow = reject;
    });

    const resultPromise = withTimeout(slowPromise, 500, "fallback");
    await vi.advanceTimersByTimeAsync(500);
    const result = await resultPromise;

    expect(result).toBe("fallback");
    expect(vi.getTimerCount()).toBe(0);

    rejectSlow?.(new Error("late failure after timeout"));
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("falls back to DEFAULT_PROBE_TIMEOUT_MS when timeoutMs is <= 0 or non-finite", async () => {
    vi.useFakeTimers();
    const neverResolves = new Promise<string>(() => undefined);

    const zeroTimeoutPromise = withTimeout(neverResolves, 0, "fallback-zero");
    const nanTimeoutPromise = withTimeout(neverResolves, Number.NaN, "fallback-nan");

    let settled = false;
    void zeroTimeoutPromise.then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(DEFAULT_PROBE_TIMEOUT_MS - 1);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(await zeroTimeoutPromise).toBe("fallback-zero");
    expect(await nanTimeoutPromise).toBe("fallback-nan");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("probeBrowserCapabilities", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("probes full hardware environment and exact codec matrix", async () => {
    const isVideoDecodeSupported = vi.fn(async () => ({ supported: true }));
    const isVideoEncodeSupported = vi.fn(async () => ({ supported: true }));
    const isAudioDecodeSupported = vi.fn(async () => ({ supported: true }));
    const isAudioEncodeSupported = vi.fn(async () => ({ supported: true }));

    const env = createFullHardwareEnv({
      isVideoDecodeSupported,
      isVideoEncodeSupported,
      isAudioDecodeSupported,
      isAudioEncodeSupported,
    });

    const report = await probeBrowserCapabilities(env);

    expect(report).toEqual({
      webgpu: {
        supported: true,
        isFallbackAdapter: false,
        vendor: "apple",
        architecture: "metal-3",
        maxBufferSizeBytes: GIB_BYTES,
        maxTextureDimension2DPx: 16_384,
      },
      mediaGlobals: { hasOffscreenCanvas: true, hasVideoFrame: true },
      codecs: {
        decode: { h264: true, hevc: true, vp9: true, av1: true, aac: true, opus: true },
        encode: { h264Proxy720p: true, h264Export1080p: true, vp9: true, aac: true, opus: true },
      },
      audio: {
        hasAudioWorklet: true,
        hasAudioContext: true,
        crossOriginIsolated: true,
        hasSharedArrayBuffer: true,
      },
      storage: { opfsAvailable: true, freeStorageBytes: 8 * GIB_BYTES, isLowQuota: false },
      deviceMemoryGiB: 8,
      isMobileLike: false,
    });

    expect(isVideoDecodeSupported.mock.calls.flat()).toEqual([
      { codec: "avc1.640028" },
      { codec: "hvc1.1.6.L123.B0" },
      { codec: "vp09.00.41.08" },
      { codec: "av01.0.08M.08" },
    ]);
    expect(isAudioDecodeSupported.mock.calls.flat()).toEqual([
      { codec: "mp4a.40.2", sampleRate: 48_000, numberOfChannels: 2 },
      { codec: "opus", sampleRate: 48_000, numberOfChannels: 2 },
    ]);
    expect(isVideoEncodeSupported.mock.calls.flat()).toEqual([
      {
        codec: "avc1.4d001f",
        width: 1280,
        height: 720,
        bitrate: 2_500_000,
        framerate: 30,
        avc: { format: "avc" },
      },
      {
        codec: "avc1.4d002a",
        width: 1920,
        height: 1080,
        bitrate: 8_000_000,
        framerate: 30,
        avc: { format: "avc" },
      },
      { codec: "vp09.00.41.08", width: 1920, height: 1080, bitrate: 6_000_000, framerate: 30 },
    ]);
    expect(isAudioEncodeSupported.mock.calls.flat()).toEqual([
      { codec: "mp4a.40.2", sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 },
      { codec: "opus", sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 },
    ]);
  });

  it("handles legacy adapter.isFallbackAdapter and missing adapter info/limits", async () => {
    const env = createFullHardwareEnv({
      requestWebGpuAdapter: async () => ({
        isFallbackAdapter: true,
      }),
    });

    const report = await probeBrowserCapabilities(env);

    expect(report.webgpu).toEqual({
      supported: true,
      isFallbackAdapter: true,
      vendor: null,
      architecture: null,
      maxBufferSizeBytes: 0,
      maxTextureDimension2DPx: 0,
    });
  });

  it("returns false cleanly when WebGPU and WebCodecs APIs throw", async () => {
    const env = createFullHardwareEnv({
      requestWebGpuAdapter: async () => {
        throw new Error("GPU driver crash");
      },
      isVideoDecodeSupported: async () => {
        throw new DOMException("NotSupportedError");
      },
      isVideoEncodeSupported: async () => {
        throw new Error("Encoder init failed");
      },
      isAudioDecodeSupported: async () => {
        throw new Error("Audio decode probe failed");
      },
      isAudioEncodeSupported: async () => {
        throw new Error("Audio encode probe failed");
      },
    });

    const report = await probeBrowserCapabilities(env);

    expect(report.webgpu).toEqual({
      supported: false,
      isFallbackAdapter: false,
      vendor: null,
      architecture: null,
      maxBufferSizeBytes: 0,
      maxTextureDimension2DPx: 0,
    });
    expect(report.codecs).toEqual({
      decode: {
        h264: false,
        hevc: false,
        vp9: false,
        av1: false,
        aac: false,
        opus: false,
      },
      encode: {
        h264Proxy720p: false,
        h264Export1080p: false,
        vp9: false,
        aac: false,
        opus: false,
      },
    });
  });

  it("marks opfsAvailable false on OPFS SecurityError rejection", async () => {
    const env = createFullHardwareEnv({
      getOpfsDirectory: async () => {
        throw new DOMException("Access denied", "SecurityError");
      },
    });

    const report = await probeBrowserCapabilities(env);

    expect(report.storage.opfsAvailable).toBe(false);
    expect(report.storage.freeStorageBytes).toBe(8 * GIB_BYTES);
    expect(report.storage.isLowQuota).toBe(false);
  });

  it("returns freeStorageBytes null and isLowQuota false for null, NaN, or Infinity estimates", async () => {
    const nullEstimateReport = await probeBrowserCapabilities(
      createFullHardwareEnv({ estimateStorage: async () => null }),
    );
    expect(nullEstimateReport.storage.freeStorageBytes).toBeNull();
    expect(nullEstimateReport.storage.isLowQuota).toBe(false);

    const nanEstimateReport = await probeBrowserCapabilities(
      createFullHardwareEnv({
        estimateStorage: async () => ({ quota: Number.NaN, usage: 0 }),
      }),
    );
    expect(nanEstimateReport.storage.freeStorageBytes).toBeNull();
    expect(nanEstimateReport.storage.isLowQuota).toBe(false);

    const infEstimateReport = await probeBrowserCapabilities(
      createFullHardwareEnv({
        estimateStorage: async () => ({ quota: 10 * GIB_BYTES, usage: Number.POSITIVE_INFINITY }),
      }),
    );
    expect(infEstimateReport.storage.freeStorageBytes).toBeNull();
    expect(infEstimateReport.storage.isLowQuota).toBe(false);
  });

  it("marks isLowQuota true when free storage is strictly below 2 GiB", async () => {
    const twoGiBBytes = 2 * GIB_BYTES;
    const report = await probeBrowserCapabilities(
      createFullHardwareEnv({
        estimateStorage: async () => ({ quota: twoGiBBytes, usage: 1 }),
      }),
    );

    expect(report.storage.freeStorageBytes).toBe(twoGiBBytes - 1);
    expect(report.storage.isLowQuota).toBe(true);

    const exactTwoGiBReport = await probeBrowserCapabilities(
      createFullHardwareEnv({
        estimateStorage: async () => ({ quota: twoGiBBytes, usage: 0 }),
      }),
    );
    expect(exactTwoGiBReport.storage.freeStorageBytes).toBe(twoGiBBytes);
    expect(exactTwoGiBReport.storage.isLowQuota).toBe(false);
  });
});

describe("createBrowserCapabilityEnvironment", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to Safari/Firefox User-Agent regex when userAgentData.mobile is undefined", () => {
    vi.stubGlobal("navigator", {
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      deviceMemory: 4,
    });
    const iosEnv = createBrowserCapabilityEnvironment();
    expect(iosEnv.isMobileLike).toBe(true);
    expect(iosEnv.deviceMemoryGiB).toBe(4);

    vi.stubGlobal("navigator", {
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0; rv:128.0) Gecko/20100101 Firefox/128.0",
      deviceMemory: Number.NaN,
    });
    const desktopFirefoxEnv = createBrowserCapabilityEnvironment();
    expect(desktopFirefoxEnv.isMobileLike).toBe(false);
    expect(desktopFirefoxEnv.deviceMemoryGiB).toBeNull();
  });

  it("prefers navigator.userAgentData.mobile when defined and validates deviceMemory", () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
      userAgentData: { mobile: true },
      deviceMemory: 0,
    });
    const envWithUaData = createBrowserCapabilityEnvironment();
    expect(envWithUaData.isMobileLike).toBe(true);
    expect(envWithUaData.deviceMemoryGiB).toBeNull();
  });

  it("safely probes browser globals when present or absent", async () => {
    vi.stubGlobal("OffscreenCanvas", class {});
    vi.stubGlobal("VideoFrame", class {});
    vi.stubGlobal("AudioWorkletNode", class {});
    vi.stubGlobal("AudioContext", class {});
    vi.stubGlobal("SharedArrayBuffer", ArrayBuffer);
    vi.stubGlobal("crossOriginIsolated", true);
    vi.stubGlobal("VideoDecoder", {
      isConfigSupported: async () => ({ supported: true }),
    });
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      gpu: {
        requestAdapter: async () => ({ info: { vendor: "nvidia" } }),
      },
      storage: {
        getDirectory: async () => ({}),
        estimate: async () => ({ quota: 4 * GIB_BYTES, usage: GIB_BYTES }),
      },
      deviceMemory: 16,
    });

    const env = createBrowserCapabilityEnvironment();
    expect(env.hasOffscreenCanvas).toBe(true);
    expect(env.hasVideoFrame).toBe(true);
    expect(env.hasAudioWorklet).toBe(true);
    expect(env.hasAudioContext).toBe(true);
    expect(env.crossOriginIsolated).toBe(true);
    expect(env.hasSharedArrayBuffer).toBe(true);
    expect(env.deviceMemoryGiB).toBe(16);
    expect(env.isMobileLike).toBe(false);
    expect(env.isVideoEncodeSupported).toBeNull();
    expect(await env.requestWebGpuAdapter?.()).toEqual({ info: { vendor: "nvidia" } });
    expect(await env.isVideoDecodeSupported?.({ codec: "avc1.640028" })).toEqual({
      supported: true,
    });
    expect(await env.estimateStorage?.()).toEqual({ quota: 4 * GIB_BYTES, usage: GIB_BYTES });
    expect(await env.getOpfsDirectory?.()).toEqual({});
  });
});
