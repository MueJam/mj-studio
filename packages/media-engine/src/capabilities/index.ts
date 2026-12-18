import { createBrowserCapabilityEnvironment } from "./browser-env";
import { routeCapabilities } from "./fallback-router";
import { probeBrowserCapabilities } from "./probes";
import type { BrowserCapabilityReport, CapabilityRoutingDecision, ProbeOptions } from "./types";

export { createBrowserCapabilityEnvironment } from "./browser-env";
export { routeCapabilities } from "./fallback-router";
export {
  DEFAULT_PROBE_TIMEOUT_MS,
  probeAudioIsolation,
  probeBrowserCapabilities,
  probeCodecs,
  probeMediaGlobals,
  probeStorage,
  probeWebGpu,
  withTimeout,
} from "./probes";
export type {
  AudioCodecConfigDescriptor,
  AudioIsolationProbeResult,
  AudioTransportMode,
  BrowserCapabilityReport,
  CapabilityBlockingReason,
  CapabilityRoutingDecision,
  CapabilityWarningCode,
  CodecDecodeSupport,
  CodecEncodeSupport,
  CodecSupportMatrix,
  CodecSupportResponse,
  ExportPipelineMode,
  ICapabilityEnvironment,
  MediaGlobalsProbeResult,
  PlayheadClockMode,
  ProbeOptions,
  ProxyIngestMode,
  StorageEstimateLike,
  StorageProbeResult,
  StorageStrategyMode,
  TexturePoolTierMiB,
  VideoDecodeConfigDescriptor,
  VideoEncodeConfigDescriptor,
  WebGpuAdapterInfoLike,
  WebGpuAdapterLike,
  WebGpuAdapterLimitsLike,
  WebGpuProbeResult,
} from "./types";

/** Combined startup probe report and deterministic routing decision. */
export interface StartupCapabilityResult {
  readonly report: BrowserCapabilityReport;
  readonly decision: CapabilityRoutingDecision;
}

/**
 * Convenience startup entry point running browser probes and Section 7.2 routing.
 * Must run on the Main Window Thread so `AudioContext` and `AudioWorkletNode` are detectable.
 */
export async function detectAndRouteCapabilities(
  options?: ProbeOptions,
): Promise<StartupCapabilityResult> {
  const env = createBrowserCapabilityEnvironment();
  const report = await probeBrowserCapabilities(env, options);
  const decision = routeCapabilities(report);
  return { report, decision };
}
