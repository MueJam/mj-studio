import type {
  AudioCodecConfigDescriptor,
  CodecSupportResponse,
  ICapabilityEnvironment,
  StorageEstimateLike,
  VideoDecodeConfigDescriptor,
  VideoEncodeConfigDescriptor,
  WebGpuAdapterLike,
} from "./types";

const MOBILE_UA_REGEX = /Mobi|Android|iPhone|iPad|iPod/i;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function readCodecSupportChecker<TConfig>(
  root: Record<string, unknown>,
  globalName: string,
): ((config: TConfig) => Promise<CodecSupportResponse>) | null {
  const codecHost = root[globalName];
  if (typeof codecHost !== "function" && (typeof codecHost !== "object" || codecHost === null)) {
    return null;
  }
  const checker = (codecHost as Record<string, unknown>).isConfigSupported;
  if (typeof checker !== "function") {
    return null;
  }
  return (config: TConfig) =>
    (checker as (cfg: TConfig) => Promise<CodecSupportResponse>).call(codecHost, config);
}

function readRequestWebGpuAdapter(
  nav: Record<string, unknown> | null,
): ICapabilityEnvironment["requestWebGpuAdapter"] {
  const gpu = asRecord(nav?.gpu);
  if (gpu === null || typeof gpu.requestAdapter !== "function") {
    return null;
  }
  const requestAdapter = gpu.requestAdapter as () => Promise<WebGpuAdapterLike | null>;
  return () => requestAdapter.call(gpu);
}

function readStorageProbes(nav: Record<string, unknown> | null): {
  readonly getOpfsDirectory: ICapabilityEnvironment["getOpfsDirectory"];
  readonly estimateStorage: ICapabilityEnvironment["estimateStorage"];
} {
  const storage = asRecord(nav?.storage);
  if (storage === null) {
    return { getOpfsDirectory: null, estimateStorage: null };
  }
  const getOpfsDirectory =
    typeof storage.getDirectory === "function"
      ? () => (storage.getDirectory as () => Promise<unknown>).call(storage)
      : null;
  const estimateStorage =
    typeof storage.estimate === "function"
      ? () => (storage.estimate as () => Promise<StorageEstimateLike | null>).call(storage)
      : null;
  return { getOpfsDirectory, estimateStorage };
}

function readDeviceMemoryGiB(nav: Record<string, unknown> | null): number | null {
  const rawMemory = nav?.deviceMemory;
  return typeof rawMemory === "number" && Number.isFinite(rawMemory) && rawMemory > 0
    ? rawMemory
    : null;
}

function readIsMobileLike(nav: Record<string, unknown> | null): boolean {
  const uaData = asRecord(nav?.userAgentData);
  if (typeof uaData?.mobile === "boolean") {
    return uaData.mobile;
  }
  const userAgent = typeof nav?.userAgent === "string" ? nav.userAgent : "";
  return MOBILE_UA_REGEX.test(userAgent);
}

/**
 * Creates an `ICapabilityEnvironment` adapter backed by `globalThis` browser APIs.
 *
 * WARNING: Must run on the Main Window Thread, not inside a Web Worker where
 * `AudioContext` and `AudioWorkletNode` are undefined.
 */
export function createBrowserCapabilityEnvironment(): ICapabilityEnvironment {
  const root = globalThis as unknown as Record<string, unknown>;
  const nav = asRecord(root.navigator);
  const { getOpfsDirectory, estimateStorage } = readStorageProbes(nav);

  return {
    requestWebGpuAdapter: readRequestWebGpuAdapter(nav),
    hasOffscreenCanvas: typeof root.OffscreenCanvas === "function",
    hasVideoFrame: typeof root.VideoFrame === "function",
    isVideoDecodeSupported: readCodecSupportChecker<VideoDecodeConfigDescriptor>(
      root,
      "VideoDecoder",
    ),
    isVideoEncodeSupported: readCodecSupportChecker<VideoEncodeConfigDescriptor>(
      root,
      "VideoEncoder",
    ),
    isAudioDecodeSupported: readCodecSupportChecker<AudioCodecConfigDescriptor>(
      root,
      "AudioDecoder",
    ),
    isAudioEncodeSupported: readCodecSupportChecker<AudioCodecConfigDescriptor>(
      root,
      "AudioEncoder",
    ),
    hasAudioWorklet: typeof root.AudioWorkletNode === "function",
    hasAudioContext: typeof root.AudioContext === "function",
    crossOriginIsolated: root.crossOriginIsolated === true,
    hasSharedArrayBuffer: typeof root.SharedArrayBuffer === "function",
    getOpfsDirectory,
    estimateStorage,
    deviceMemoryGiB: readDeviceMemoryGiB(nav),
    isMobileLike: readIsMobileLike(nav),
  };
}
