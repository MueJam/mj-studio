import type { ClockSnapshot, IAudioClockReader, StereoPcmChunk } from "../audio/worklet/types";
import type { ITextureLease } from "../decode/types";
import type { FrameRenderRequest } from "../gpu/types";
import { FLICKS_PER_SECOND } from "../ingest/pts-index";

export { FLICKS_PER_SECOND };

/** Exact Flicks per millisecond (`705_600`). */
export const FLICKS_PER_MS = FLICKS_PER_SECOND / 1_000;

/** Strict audio-master video sync tolerance (`±15 ms = ±10_584_000` Flicks, `REQ-MED-02`). */
export const AV_SYNC_WINDOW_MS = 15;
export const AV_SYNC_WINDOW_FLICKS = AV_SYNC_WINDOW_MS * FLICKS_PER_MS;

/** Default video lag threshold triggering a keyframe-aligned recovery seek (`250 ms`). */
export const DEFAULT_RESYNC_THRESHOLD_MS = 250;
export const DEFAULT_RESYNC_THRESHOLD_FLICKS = DEFAULT_RESYNC_THRESHOLD_MS * FLICKS_PER_MS;

/** Minimum cooldown between consecutive recovery seeks preventing slow-decoder thrashing. */
export const DEFAULT_RESYNC_COOLDOWN_MS = 200;

/** Default maximum sequential frame drops before escalating to a keyframe seek. */
export const DEFAULT_MAX_CATCHUP_FRAMES = 4;

/** Target 60 fps frame budget SLA (`REQ-PERF-01`). */
export const TARGET_FRAME_BUDGET_MS = 16.6;

/** Exact `T-002` `crates/muejam-kernel/src/model/ids.rs` constant clip speed bounds (`1/16x..64x`). */
export const MIN_SPEED_MULTIPLIER = 0.0625;
export const MAX_SPEED_MULTIPLIER = 64.0;

/** Audible pitch-preserved WSOLA range; clips outside this range mute audio cleanly. */
export const MIN_WSOLA_SPEED = 0.125;
export const MAX_WSOLA_SPEED = 16.0;

/** Canonical periodic-Hann 50% overlap WSOLA parameters (`48 kHz`). */
export const WSOLA_FRAME_LEN = 1_024;
export const WSOLA_SYNTHESIS_HOP = 512;
export const WSOLA_SEARCH_TOLERANCE = 256;

/** Default zero-alloc rolling frame-time histogram window size. */
export const DEFAULT_FRAME_TIME_RING_SIZE = 256;

/** Decision emitted by `VideoPtsSlaver.evaluate()` on every playback tick. */
export type SlaverAction = "present" | "hold" | "drop-catchup" | "resync-seek";

/** Result of evaluating a decoded frame's timeline-space PTS against the master clock. */
export interface SlaverDecision {
  readonly action: SlaverAction;
  /** Signed `frameTimelinePtsFlicks - masterClockFlicks` in real playback time. */
  readonly driftFlicks: number;
  readonly masterClockFlicks: number;
}

/** Active video/visual clip timing metadata consumed by `PlaybackCoordinator`. */
export interface PlaybackClipDescriptor {
  readonly clipId: string;
  readonly timelineStartFlicks: number;
  readonly timelineDurationFlicks: number;
  readonly sourceInFlicks: number;
  /** Constant speed multiplier inside `[MIN_SPEED_MULTIPLIER, MAX_SPEED_MULTIPLIER]`. */
  readonly speedMultiplier: number;
  readonly layerInput: Omit<FrameRenderRequest["layers"][number], "texture">;
}

/** Result returned by `IVideoFrameProvider.acquireFrameAtSourcePts()`. */
export interface AcquiredVideoFrame {
  readonly lease: ITextureLease;
  /** Actual decoded source media PTS in exact `int53` Flicks. */
  readonly frameSourcePtsFlicks: number;
}

/** Narrow port decoupling `PlaybackCoordinator` from `T-013`'s `SeekableVideoDecoderSession`. */
export interface IVideoFrameProvider {
  acquireFrameAtSourcePts(clipId: string, sourcePtsFlicks: number): AcquiredVideoFrame | null;
  requestKeyframeResync?(clipId: string, sourcePtsFlicks: number): void;
}

/** Narrow port decoupling `PlaybackCoordinator` from `T-014`'s `WebGpuCompositor`. */
export interface ICompositorPort {
  renderFrame(request: FrameRenderRequest): void;
}

/** Narrow audio ring producer port matching `T-016`'s `AudioSabRingProducer` / `MessagePortAudioProducer`. */
export interface IAudioSabProducerPort {
  getTargetEpoch(): number;
  getFreeFrames(): number;
  beginSeekEpoch(newEpoch: number): void;
  writeChunk(chunk: StereoPcmChunk, offsetFrames?: number): number;
}

/**
 * Synchronous pre-decoded stereo window port decoupling `AudioStreamPump` from async disk I/O.
 * In the Media Worker, wrap `T-015`'s async `RollingChunkAudioMixer.mixWindowAtFrame()` with a
 * synchronous staging ring adapter that fills this port.
 */
export interface IAudioMixerPort {
  readonly sampleRateHz: number;
  mixSourceWindow(params: {
    readonly sourceStartFrame: number;
    readonly frameCount: number;
    readonly signal?: AbortSignal;
  }): StereoPcmChunk;
}

/** Result of one zero-alloc `WsolaTimeStretcher.process()` call. */
export interface WsolaProcessResult {
  /** Input frames ingested from caller's `src` slice into the internal ring. */
  readonly consumedInputFrames: number;
  readonly producedOutputFrames: number;
  /** Input frames currently buffered internally awaiting future hops. */
  readonly bufferedInputFrames: number;
}

/** Zero-alloc rolling frame-time percentiles (`p50/p95/p99` ms). */
export interface FrameTimeStats {
  readonly sampleCount: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly maxMs: number;
}

/** Cumulative playback coordinator telemetry (polled with zero React re-renders). */
export interface PlaybackMetrics {
  readonly ticks: number;
  readonly presentedFrames: number;
  readonly heldFrames: number;
  readonly droppedFrames: number;
  readonly resyncCount: number;
  readonly lastDriftFlicks: number;
  readonly lastClockFlicks: number;
  readonly activeLeases: number;
  readonly frameTimes: FrameTimeStats;
}

/** Optional `PlaybackCoordinator` constructor config. */
export interface PlaybackCoordinatorOptions {
  readonly clockReader: IAudioClockReader;
  readonly frameProvider: IVideoFrameProvider;
  readonly compositor: ICompositorPort;
  readonly targetTexture: FrameRenderRequest["targetTexture"];
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly audioUnavailable?: boolean;
  readonly resyncThresholdMs?: number;
  readonly resyncCooldownMs?: number;
  readonly maxCatchupFrames?: number;
}

/** Error raised when ticking or seeking after `PlaybackCoordinator.dispose()`. */
export class PlaybackDisposedError extends Error {
  public constructor() {
    super("PlaybackCoordinator has been disposed.");
    this.name = "PlaybackDisposedError";
  }
}

export type { ClockSnapshot, IAudioClockReader, ITextureLease, StereoPcmChunk };
