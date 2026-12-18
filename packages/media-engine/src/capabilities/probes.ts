import type {
  AudioCodecConfigDescriptor,
  AudioIsolationProbeResult,
  BrowserCapabilityReport,
  CodecSupportMatrix,
  CodecSupportResponse,
  ICapabilityEnvironment,
  MediaGlobalsProbeResult,
  ProbeOptions,
  StorageProbeResult,
  VideoDecodeConfigDescriptor,
  VideoEncodeConfigDescriptor,
  WebGpuAdapterLike,
  WebGpuProbeResult,
} from "./types";

/** Default maximum wait time per capability probe before falling back safely. */
export const DEFAULT_PROBE_TIMEOUT_MS = 3_000;

const TWO_GIB_BYTES = 2 * 1024 * 1024 * 1024;

const UNSUPPORTED_WEBGPU_RESULT: WebGpuProbeResult = {
  supported: false,
  isFallbackAdapter: false,
  vendor: null,
  architecture: null,
  maxBufferSizeBytes: 0,
  maxTextureDimension2DPx: 0,
};

const VIDEO_DECODE_CONFIGS: Readonly<
  Record<"h264" | "hevc" | "vp9" | "av1", VideoDecodeConfigDescriptor>
> = {
  h264: { codec: "avc1.640028" },
  hevc: { codec: "hvc1.1.6.L123.B0" },
  vp9: { codec: "vp09.00.41.08" },
  av1: { codec: "av01.0.08M.08" },
};

const AUDIO_DECODE_CONFIGS: Readonly<Record<"aac" | "opus", AudioCodecConfigDescriptor>> = {
  aac: { codec: "mp4a.40.2", sampleRate: 48_000, numberOfChannels: 2 },
  opus: { codec: "opus", sampleRate: 48_000, numberOfChannels: 2 },
};

const VIDEO_ENCODE_CONFIGS: Readonly<
  Record<"h264Proxy720p" | "h264Export1080p" | "vp9", VideoEncodeConfigDescriptor>
> = {
  h264Proxy720p: {
    codec: "avc1.4d001f",
    width: 1280,
    height: 720,
    bitrate: 2_500_000,
    framerate: 30,
    avc: { format: "avc" },
  },
  h264Export1080p: {
    codec: "avc1.4d002a",
    width: 1920,
    height: 1080,
    bitrate: 8_000_000,
    framerate: 30,
    avc: { format: "avc" },
  },
  vp9: {
    codec: "vp09.00.41.08",
    width: 1920,
    height: 1080,
    bitrate: 6_000_000,
    framerate: 30,
  },
};

const AUDIO_ENCODE_CONFIGS: Readonly<Record<"aac" | "opus", AudioCodecConfigDescriptor>> = {
  aac: { codec: "mp4a.40.2", sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 },
  opus: { codec: "opus", sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 },
};

function normalizeTimeoutMs(timeoutMs: number): number {
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_PROBE_TIMEOUT_MS;
}

function toFiniteNumberOrZero(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Races an async probe against a bounded timeout and returns `fallback` on timeout.
 * Always clears its timer and suppresses late post-timeout rejections.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T,
): Promise<T> {
  const effectiveTimeoutMs = normalizeTimeoutMs(timeoutMs);
  // Prevent unhandled rejection crashes when a slow probe rejects after timeout wins.
  promise.catch(() => undefined);

  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<T>((resolve) => {
    timerId = setTimeout(() => resolve(fallback), effectiveTimeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

function formatWebGpuAdapter(adapter: WebGpuAdapterLike): WebGpuProbeResult {
  return {
    supported: true,
    isFallbackAdapter: adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter ?? false,
    vendor: adapter.info?.vendor ?? null,
    architecture: adapter.info?.architecture ?? null,
    maxBufferSizeBytes: toFiniteNumberOrZero(adapter.limits?.maxBufferSize),
    maxTextureDimension2DPx: toFiniteNumberOrZero(adapter.limits?.maxTextureDimension2D),
  };
}

/** Probes WebGPU adapter availability, software fallback status, and hardware limits. */
export async function probeWebGpu(
  env: ICapabilityEnvironment,
  timeoutMs: number,
): Promise<WebGpuProbeResult> {
  if (env.requestWebGpuAdapter === null) {
    return UNSUPPORTED_WEBGPU_RESULT;
  }
  try {
    const adapter = await withTimeout(env.requestWebGpuAdapter(), timeoutMs, null);
    return adapter === null ? UNSUPPORTED_WEBGPU_RESULT : formatWebGpuAdapter(adapter);
  } catch {
    return UNSUPPORTED_WEBGPU_RESULT;
  }
}

/** Reads synchronous OffscreenCanvas and VideoFrame global support flags. */
export function probeMediaGlobals(env: ICapabilityEnvironment): MediaGlobalsProbeResult {
  return {
    hasOffscreenCanvas: env.hasOffscreenCanvas,
    hasVideoFrame: env.hasVideoFrame,
  };
}

async function checkCodecConfig<TConfig>(
  checkFn: ((config: TConfig) => Promise<CodecSupportResponse>) | null,
  config: TConfig,
  timeoutMs: number,
): Promise<boolean> {
  if (checkFn === null) {
    return false;
  }
  try {
    const response = await withTimeout(checkFn(config), timeoutMs, { supported: false });
    return response.supported === true;
  } catch {
    return false;
  }
}

async function probeConfigMap<TKey extends string, TConfig>(
  checkFn: ((config: TConfig) => Promise<CodecSupportResponse>) | null,
  configs: Readonly<Record<TKey, TConfig>>,
  timeoutMs: number,
): Promise<Record<TKey, boolean>> {
  const keys = Object.keys(configs) as TKey[];
  const entries = await Promise.all(
    keys.map(async (key) => {
      const supported = await checkCodecConfig(checkFn, configs[key], timeoutMs);
      return [key, supported] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<TKey, boolean>;
}

/** Probes bounded WebCodecs decode and encode support matrices with timeout protection. */
export async function probeCodecs(
  env: ICapabilityEnvironment,
  timeoutMs: number,
): Promise<CodecSupportMatrix> {
  const [videoDecode, audioDecode, videoEncode, audioEncode] = await Promise.all([
    probeConfigMap(env.isVideoDecodeSupported, VIDEO_DECODE_CONFIGS, timeoutMs),
    probeConfigMap(env.isAudioDecodeSupported, AUDIO_DECODE_CONFIGS, timeoutMs),
    probeConfigMap(env.isVideoEncodeSupported, VIDEO_ENCODE_CONFIGS, timeoutMs),
    probeConfigMap(env.isAudioEncodeSupported, AUDIO_ENCODE_CONFIGS, timeoutMs),
  ]);

  return {
    decode: { ...videoDecode, ...audioDecode },
    encode: { ...videoEncode, ...audioEncode },
  };
}

/** Reads main-thread AudioWorklet, AudioContext, and cross-origin isolation flags. */
export function probeAudioIsolation(env: ICapabilityEnvironment): AudioIsolationProbeResult {
  return {
    hasAudioWorklet: env.hasAudioWorklet,
    hasAudioContext: env.hasAudioContext,
    crossOriginIsolated: env.crossOriginIsolated,
    hasSharedArrayBuffer: env.hasSharedArrayBuffer,
  };
}

async function probeOpfsAvailable(
  getOpfsDirectory: ICapabilityEnvironment["getOpfsDirectory"],
  timeoutMs: number,
): Promise<boolean> {
  if (getOpfsDirectory === null) {
    return false;
  }
  try {
    const directory = await withTimeout(getOpfsDirectory(), timeoutMs, null);
    return directory !== null;
  } catch {
    return false;
  }
}

async function probeFreeStorageBytes(
  estimateStorage: ICapabilityEnvironment["estimateStorage"],
  timeoutMs: number,
): Promise<number | null> {
  if (estimateStorage === null) {
    return null;
  }
  try {
    const estimate = await withTimeout(estimateStorage(), timeoutMs, null);
    if (estimate === null) {
      return null;
    }
    const { quota, usage } = estimate;
    if (
      typeof quota !== "number" ||
      typeof usage !== "number" ||
      !Number.isFinite(quota) ||
      !Number.isFinite(usage)
    ) {
      return null;
    }
    return Math.max(0, quota - usage);
  } catch {
    return null;
  }
}

/** Probes OPFS directory availability and remaining origin storage quota. */
export async function probeStorage(
  env: ICapabilityEnvironment,
  timeoutMs: number,
): Promise<StorageProbeResult> {
  const [opfsAvailable, freeStorageBytes] = await Promise.all([
    probeOpfsAvailable(env.getOpfsDirectory, timeoutMs),
    probeFreeStorageBytes(env.estimateStorage, timeoutMs),
  ]);
  const isLowQuota = freeStorageBytes !== null && freeStorageBytes < TWO_GIB_BYTES;
  return { opfsAvailable, freeStorageBytes, isLowQuota };
}

/** Runs all startup browser capability probes concurrently with bounded timeouts. */
export async function probeBrowserCapabilities(
  env: ICapabilityEnvironment,
  options?: ProbeOptions,
): Promise<BrowserCapabilityReport> {
  const timeoutMs = normalizeTimeoutMs(options?.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS);
  const [webgpu, codecs, storage] = await Promise.all([
    probeWebGpu(env, timeoutMs),
    probeCodecs(env, timeoutMs),
    probeStorage(env, timeoutMs),
  ]);

  return {
    webgpu,
    mediaGlobals: probeMediaGlobals(env),
    codecs,
    audio: probeAudioIsolation(env),
    storage,
    deviceMemoryGiB: env.deviceMemoryGiB,
    isMobileLike: env.isMobileLike,
  };
}
