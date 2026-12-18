/** Tiered GPUTexture cache cap in MiB (`SRS v1.2.2 §3.3.A.2`). */
export type TexturePoolTierMiB = 128 | 256 | 512;

/** Export encoding pipeline selected at startup (`SRS v1.2.2 §7.2`). */
export type ExportPipelineMode = "webcodecs-mp4" | "webcodecs-webm" | "cloud-render-p1";

/** Background proxy transcode mode on asset ingest (`REQ-MED-07`). */
export type ProxyIngestMode = "local-720p-h264" | "skip-or-cloud";

/** Real-time audio transport bridge between Media Worker and AudioWorklet. */
export type AudioTransportMode = "sab-ring" | "message-port-chunks" | "audio-unavailable";

/** Timeline playhead synchronization source (`REQ-MED-02`). */
export type PlayheadClockMode = "sab-atomic" | "raf-interpolated";

/** Client asset persistence and eviction strategy (`SRS v1.2.2 §7.2`). */
export type StorageStrategyMode =
  | "opfs-local-first"
  | "opfs-lru-evict-and-r2-range"
  | "r2-range-only";

/** Hard capability blockers that prevent launching the studio runtime. */
export type CapabilityBlockingReason =
  | "WEBGPU_UNSUPPORTED"
  | "OFFSCREEN_CANVAS_UNSUPPORTED"
  | "VIDEO_FRAME_UNSUPPORTED"
  | "H264_DECODE_UNSUPPORTED"
  | "AUDIO_WORKLET_UNSUPPORTED";

/** Non-blocking degradation codes surfaced to studio startup telemetry/UI. */
export type CapabilityWarningCode =
  | "SOFTWARE_WEBGPU_ADAPTER"
  | "UNSUPPORTED_H264_FALLBACK_WEBM"
  | "NO_LOCAL_EXPORT_PIPELINE"
  | "NO_LOCAL_AUDIO_DECODER"
  | "NON_ISOLATED_MESSAGE_PORT"
  | "OPFS_UNAVAILABLE"
  | "LOW_OPFS_QUOTA_LRU";

/** Probed WebGPU adapter capabilities and safety limits. */
export interface WebGpuProbeResult {
  readonly supported: boolean;
  readonly isFallbackAdapter: boolean;
  readonly vendor: string | null;
  readonly architecture: string | null;
  readonly maxBufferSizeBytes: number;
  readonly maxTextureDimension2DPx: number;
}

/** Required DOM/Worker media primitives (`REQ-MED-01`). */
export interface MediaGlobalsProbeResult {
  readonly hasOffscreenCanvas: boolean;
  readonly hasVideoFrame: boolean;
}

/** WebCodecs hardware/software decoding support matrix. */
export interface CodecDecodeSupport {
  readonly h264: boolean;
  readonly hevc: boolean;
  readonly vp9: boolean;
  readonly av1: boolean;
  readonly aac: boolean;
  readonly opus: boolean;
}

/** WebCodecs encoding support matrix split by 720p proxy vs. 1080p export. */
export interface CodecEncodeSupport {
  readonly h264Proxy720p: boolean;
  readonly h264Export1080p: boolean;
  readonly vp9: boolean;
  readonly aac: boolean;
  readonly opus: boolean;
}

/** Combined WebCodecs decode and encode support flags. */
export interface CodecSupportMatrix {
  readonly decode: CodecDecodeSupport;
  readonly encode: CodecEncodeSupport;
}

/** Main-thread AudioWorklet and cross-origin isolation capabilities. */
export interface AudioIsolationProbeResult {
  readonly hasAudioWorklet: boolean;
  readonly hasAudioContext: boolean;
  readonly crossOriginIsolated: boolean;
  readonly hasSharedArrayBuffer: boolean;
}

/** OPFS directory usability and storage quota metrics. */
export interface StorageProbeResult {
  readonly opfsAvailable: boolean;
  readonly freeStorageBytes: number | null;
  readonly isLowQuota: boolean;
}

/** Complete startup probe report produced before capability routing. */
export interface BrowserCapabilityReport {
  readonly webgpu: WebGpuProbeResult;
  readonly mediaGlobals: MediaGlobalsProbeResult;
  readonly codecs: CodecSupportMatrix;
  readonly audio: AudioIsolationProbeResult;
  readonly storage: StorageProbeResult;
  readonly deviceMemoryGiB: number | null;
  readonly isMobileLike: boolean;
}

/** Deterministic startup routing decision (`SRS v1.2.2 §7.2`). */
export interface CapabilityRoutingDecision {
  readonly canRunStudio: boolean;
  readonly blockingReasons: readonly CapabilityBlockingReason[];
  readonly texturePoolLimitMiB: TexturePoolTierMiB;
  readonly exportPipeline: ExportPipelineMode;
  readonly proxyIngest: ProxyIngestMode;
  readonly audioTransport: AudioTransportMode;
  readonly playheadClock: PlayheadClockMode;
  readonly storageStrategy: StorageStrategyMode;
  readonly warnings: readonly CapabilityWarningCode[];
}

/** Optional configuration for bounded capability probes. */
export interface ProbeOptions {
  readonly timeoutMs?: number;
}

/** Minimal VideoDecoder.isConfigSupported payload. */
export interface VideoDecodeConfigDescriptor {
  readonly codec: string;
  readonly codedWidth?: number;
  readonly codedHeight?: number;
}

/** Minimal VideoEncoder.isConfigSupported payload. */
export interface VideoEncodeConfigDescriptor {
  readonly codec: string;
  readonly width: number;
  readonly height: number;
  readonly bitrate: number;
  readonly framerate: number;
  readonly avc?: { readonly format: "avc" | "annexb" };
}

/** Minimal AudioDecoder / AudioEncoder config payload. */
export interface AudioCodecConfigDescriptor {
  readonly codec: string;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  readonly bitrate?: number;
}

/** Structural subset of WebCodecs `isConfigSupported()` response. */
export interface CodecSupportResponse {
  readonly supported?: boolean;
}

/** Structural subset of `GPUAdapter.limits`. */
export interface WebGpuAdapterLimitsLike {
  readonly maxBufferSize?: number;
  readonly maxTextureDimension2D?: number;
}

/** Structural subset of `GPUAdapter.info`. */
export interface WebGpuAdapterInfoLike {
  readonly isFallbackAdapter?: boolean;
  readonly vendor?: string;
  readonly architecture?: string;
}

/** Structural subset of `GPUAdapter` across modern and legacy specs. */
export interface WebGpuAdapterLike {
  readonly info?: WebGpuAdapterInfoLike;
  readonly isFallbackAdapter?: boolean;
  readonly limits?: WebGpuAdapterLimitsLike;
}

/** Structural subset of `StorageEstimate`. */
export interface StorageEstimateLike {
  readonly quota?: number;
  readonly usage?: number;
}

/** Dependency-inversion port abstracting browser capability APIs. */
export interface ICapabilityEnvironment {
  readonly requestWebGpuAdapter: (() => Promise<WebGpuAdapterLike | null>) | null;
  readonly hasOffscreenCanvas: boolean;
  readonly hasVideoFrame: boolean;
  readonly isVideoDecodeSupported:
    | ((config: VideoDecodeConfigDescriptor) => Promise<CodecSupportResponse>)
    | null;
  readonly isVideoEncodeSupported:
    | ((config: VideoEncodeConfigDescriptor) => Promise<CodecSupportResponse>)
    | null;
  readonly isAudioDecodeSupported:
    | ((config: AudioCodecConfigDescriptor) => Promise<CodecSupportResponse>)
    | null;
  readonly isAudioEncodeSupported:
    | ((config: AudioCodecConfigDescriptor) => Promise<CodecSupportResponse>)
    | null;
  readonly hasAudioWorklet: boolean;
  readonly hasAudioContext: boolean;
  readonly crossOriginIsolated: boolean;
  readonly hasSharedArrayBuffer: boolean;
  readonly getOpfsDirectory: (() => Promise<unknown>) | null;
  readonly estimateStorage: (() => Promise<StorageEstimateLike | null>) | null;
  readonly deviceMemoryGiB: number | null;
  readonly isMobileLike: boolean;
}
