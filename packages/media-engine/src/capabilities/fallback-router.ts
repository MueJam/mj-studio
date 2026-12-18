import type {
  AudioIsolationProbeResult,
  AudioTransportMode,
  BrowserCapabilityReport,
  CapabilityBlockingReason,
  CapabilityRoutingDecision,
  CapabilityWarningCode,
  CodecSupportMatrix,
  ExportPipelineMode,
  PlayheadClockMode,
  ProxyIngestMode,
  StorageProbeResult,
  StorageStrategyMode,
  TexturePoolTierMiB,
} from "./types";

const MIB_BYTES = 1024 * 1024;
const MIN_BUFFER_FOR_256_MIB_BYTES = 256 * MIB_BYTES;
const MIN_BUFFER_FOR_512_MIB_BYTES = 512 * MIB_BYTES;
const HIGH_BUFFER_FOR_512_MIB_BYTES = 1024 * MIB_BYTES;
const MIN_TEXTURE_DIM_FOR_512_MIB_PX = 8192;
const LOW_DEVICE_MEMORY_GIB = 4;
const HIGH_DEVICE_MEMORY_GIB = 8;

interface ExportAndProxyDecision {
  readonly exportPipeline: ExportPipelineMode;
  readonly proxyIngest: ProxyIngestMode;
}

interface AudioAndClockDecision {
  readonly audioTransport: AudioTransportMode;
  readonly playheadClock: PlayheadClockMode;
}

function collectBlockingReasons(report: BrowserCapabilityReport): CapabilityBlockingReason[] {
  const reasons: CapabilityBlockingReason[] = [];
  if (!report.webgpu.supported) {
    reasons.push("WEBGPU_UNSUPPORTED");
  }
  if (!report.mediaGlobals.hasOffscreenCanvas) {
    reasons.push("OFFSCREEN_CANVAS_UNSUPPORTED");
  }
  if (!report.mediaGlobals.hasVideoFrame) {
    reasons.push("VIDEO_FRAME_UNSUPPORTED");
  }
  if (!report.codecs.decode.h264) {
    reasons.push("H264_DECODE_UNSUPPORTED");
  }
  if (!report.audio.hasAudioWorklet || !report.audio.hasAudioContext) {
    reasons.push("AUDIO_WORKLET_UNSUPPORTED");
  }
  return reasons;
}

function isLowTierHardware(report: BrowserCapabilityReport): boolean {
  if (!report.webgpu.supported || report.webgpu.isFallbackAdapter || report.isMobileLike) {
    return true;
  }
  if (report.deviceMemoryGiB !== null && report.deviceMemoryGiB <= LOW_DEVICE_MEMORY_GIB) {
    return true;
  }
  return report.webgpu.maxBufferSizeBytes < MIN_BUFFER_FOR_256_MIB_BYTES;
}

function isHighTierHardware(report: BrowserCapabilityReport): boolean {
  const hasHighMemoryOrUnknown =
    report.deviceMemoryGiB === null || report.deviceMemoryGiB >= HIGH_DEVICE_MEMORY_GIB;
  if (!hasHighMemoryOrUnknown) {
    return false;
  }
  const hasHighBufferBytes = report.webgpu.maxBufferSizeBytes >= HIGH_BUFFER_FOR_512_MIB_BYTES;
  const hasBalancedLimits =
    report.webgpu.maxBufferSizeBytes >= MIN_BUFFER_FOR_512_MIB_BYTES &&
    report.webgpu.maxTextureDimension2DPx >= MIN_TEXTURE_DIM_FOR_512_MIB_PX;
  return hasHighBufferBytes || hasBalancedLimits;
}

function selectTexturePoolTierMiB(
  report: BrowserCapabilityReport,
  warnings: CapabilityWarningCode[],
): TexturePoolTierMiB {
  if (report.webgpu.supported && report.webgpu.isFallbackAdapter) {
    warnings.push("SOFTWARE_WEBGPU_ADAPTER");
  }
  if (isLowTierHardware(report)) {
    return 128;
  }
  if (isHighTierHardware(report)) {
    return 512;
  }
  return 256;
}

function selectExportPipeline(
  codecs: CodecSupportMatrix,
  warnings: CapabilityWarningCode[],
): ExportPipelineMode {
  if (codecs.encode.h264Export1080p && codecs.encode.aac) {
    return "webcodecs-mp4";
  }
  if (codecs.encode.vp9 && codecs.encode.opus) {
    warnings.push("UNSUPPORTED_H264_FALLBACK_WEBM");
    return "webcodecs-webm";
  }
  warnings.push("NO_LOCAL_EXPORT_PIPELINE");
  return "cloud-render-p1";
}

function selectExportAndProxy(
  codecs: CodecSupportMatrix,
  storage: StorageProbeResult,
  warnings: CapabilityWarningCode[],
): ExportAndProxyDecision {
  if (!codecs.decode.aac && !codecs.decode.opus) {
    warnings.push("NO_LOCAL_AUDIO_DECODER");
  }
  const canEncodeLocalProxy =
    codecs.encode.h264Proxy720p && codecs.decode.h264 && storage.opfsAvailable;
  const proxyIngest: ProxyIngestMode = canEncodeLocalProxy ? "local-720p-h264" : "skip-or-cloud";
  const exportPipeline = selectExportPipeline(codecs, warnings);
  return { exportPipeline, proxyIngest };
}

function selectAudioAndClock(
  audio: AudioIsolationProbeResult,
  warnings: CapabilityWarningCode[],
): AudioAndClockDecision {
  if (!audio.hasAudioWorklet || !audio.hasAudioContext) {
    return {
      audioTransport: "audio-unavailable",
      playheadClock: "raf-interpolated",
    };
  }
  if (audio.crossOriginIsolated && audio.hasSharedArrayBuffer) {
    return {
      audioTransport: "sab-ring",
      playheadClock: "sab-atomic",
    };
  }
  warnings.push("NON_ISOLATED_MESSAGE_PORT");
  return {
    audioTransport: "message-port-chunks",
    playheadClock: "raf-interpolated",
  };
}

function selectStorageStrategy(
  storage: StorageProbeResult,
  warnings: CapabilityWarningCode[],
): StorageStrategyMode {
  if (!storage.opfsAvailable) {
    warnings.push("OPFS_UNAVAILABLE");
    return "r2-range-only";
  }
  if (storage.isLowQuota) {
    warnings.push("LOW_OPFS_QUOTA_LRU");
    return "opfs-lru-evict-and-r2-range";
  }
  return "opfs-local-first";
}

/**
 * Computes a deterministic startup capability routing decision from browser probe results.
 */
export function routeCapabilities(report: BrowserCapabilityReport): CapabilityRoutingDecision {
  const blockingReasons = collectBlockingReasons(report);
  const warnings: CapabilityWarningCode[] = [];
  const texturePoolLimitMiB = selectTexturePoolTierMiB(report, warnings);
  const { exportPipeline, proxyIngest } = selectExportAndProxy(
    report.codecs,
    report.storage,
    warnings,
  );
  const { audioTransport, playheadClock } = selectAudioAndClock(report.audio, warnings);
  const storageStrategy = selectStorageStrategy(report.storage, warnings);

  return {
    canRunStudio: blockingReasons.length === 0,
    blockingReasons,
    texturePoolLimitMiB,
    exportPipeline,
    proxyIngest,
    audioTransport,
    playheadClock,
    storageStrategy,
    warnings,
  };
}
