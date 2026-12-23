import { framesToFlicks } from "../audio/worklet/types";
import {
  AV_SYNC_WINDOW_FLICKS,
  type ClockSnapshot,
  DEFAULT_FRAME_TIME_RING_SIZE,
  DEFAULT_RESYNC_THRESHOLD_FLICKS,
  FLICKS_PER_MS,
  type FrameTimeStats,
  MAX_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
  type SlaverAction,
  type SlaverDecision,
} from "./types";

const MAX_INT53 = Number.MAX_SAFE_INTEGER;

function assertSafeFlicks(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe int53 Flicks value, got ${value}.`);
  }
}

/** Validates constant clip speed multiplier against exact Rust `T-002` `[0.0625, 64.0]` bounds. */
export function validateSpeedMultiplier(speed: number): number {
  if (!Number.isFinite(speed) || speed < MIN_SPEED_MULTIPLIER || speed > MAX_SPEED_MULTIPLIER) {
    throw new RangeError(
      `speedMultiplier must be finite in [${MIN_SPEED_MULTIPLIER}, ${MAX_SPEED_MULTIPLIER}], got ${speed}.`,
    );
  }
  return speed;
}

/** Maps a timeline Flicks timestamp to exact source media PTS under constant speed `v > 0`. */
export function mapTimelineToSourcePtsFlicks(
  timelineFlicks: number,
  timelineStartFlicks: number,
  sourceInFlicks: number,
  speedMultiplier: number,
): number {
  assertSafeFlicks(timelineFlicks, "timelineFlicks");
  assertSafeFlicks(timelineStartFlicks, "timelineStartFlicks");
  assertSafeFlicks(sourceInFlicks, "sourceInFlicks");
  const speed = validateSpeedMultiplier(speedMultiplier);
  const deltaTimeline = timelineFlicks - timelineStartFlicks;
  const deltaSource = speed === 1.0 ? deltaTimeline : Math.round(deltaTimeline * speed);
  const out = sourceInFlicks + deltaSource;
  if (!Number.isSafeInteger(out)) {
    throw new RangeError(`Mapped source PTS overflows int53: ${out}.`);
  }
  return out === 0 ? 0 : out;
}

/**
 * Maps a decoded frame's source media PTS back into timeline Flicks so `±15 ms` sync
 * tolerance is always evaluated in real playback time regardless of clip speed.
 */
export function mapSourceToTimelinePtsFlicks(
  frameSourcePtsFlicks: number,
  timelineStartFlicks: number,
  sourceInFlicks: number,
  speedMultiplier: number,
): number {
  assertSafeFlicks(frameSourcePtsFlicks, "frameSourcePtsFlicks");
  assertSafeFlicks(timelineStartFlicks, "timelineStartFlicks");
  assertSafeFlicks(sourceInFlicks, "sourceInFlicks");
  const speed = validateSpeedMultiplier(speedMultiplier);
  const deltaSource = frameSourcePtsFlicks - sourceInFlicks;
  const deltaTimeline = speed === 1.0 ? deltaSource : Math.round(deltaSource / speed);
  const out = timelineStartFlicks + deltaTimeline;
  if (!Number.isSafeInteger(out)) {
    throw new RangeError(`Mapped timeline PTS overflows int53: ${out}.`);
  }
  return out === 0 ? 0 : out;
}

/**
 * Exact `int53` audio-master video PTS slaver (`±15 ms` window, `REQ-MED-02`).
 * Includes unsynced seek-handshake hold and monotonic wall-clock fallback when audio is unavailable.
 */
export class VideoPtsSlaver {
  private readonly syncWindowFlicks: number;
  private readonly resyncThresholdFlicks: number;
  private fallbackClockFlicks = 0;
  private lastFallbackNowMs: number | null = null;
  private fallbackInitialized = false;

  public constructor(options?: {
    readonly syncWindowFlicks?: number;
    readonly resyncThresholdFlicks?: number;
  }) {
    this.syncWindowFlicks = options?.syncWindowFlicks ?? AV_SYNC_WINDOW_FLICKS;
    this.resyncThresholdFlicks = options?.resyncThresholdFlicks ?? DEFAULT_RESYNC_THRESHOLD_FLICKS;
  }

  /** Evaluates a frame's **timeline-space** PTS against the atomic audio master clock. */
  public evaluate(frameTimelinePtsFlicks: number, clock: ClockSnapshot): SlaverDecision {
    if (!clock.synced) {
      return {
        action: "hold",
        driftFlicks: 0,
        masterClockFlicks: framesToFlicks(clock.originFrame, clock.sampleRateHz),
      };
    }
    return this.evaluateAgainstMaster(frameTimelinePtsFlicks, clock.compensatedFlicks);
  }

  /** Evaluates a frame's **timeline-space** PTS against an explicit Flicks master clock. */
  public evaluateAgainstMaster(
    frameTimelinePtsFlicks: number,
    masterClockFlicks: number,
  ): SlaverDecision {
    const driftFlicks = frameTimelinePtsFlicks - masterClockFlicks;
    let action: SlaverAction = "present";
    if (driftFlicks > this.syncWindowFlicks) {
      action = "hold";
    } else if (driftFlicks < -this.resyncThresholdFlicks) {
      action = "resync-seek";
    } else if (driftFlicks < -this.syncWindowFlicks) {
      action = "drop-catchup";
    }
    return { action, driftFlicks, masterClockFlicks };
  }

  /** Advances monotonic fallback clock when `audioTransport === "audio-unavailable"`. */
  public advanceFallbackClock(
    nowMs: number,
    isPlaying: boolean,
    resetOriginFlicks?: number,
  ): number {
    if (!this.fallbackInitialized && resetOriginFlicks !== undefined) {
      this.fallbackClockFlicks = resetOriginFlicks;
      this.fallbackInitialized = true;
    }
    if (!isPlaying || !Number.isFinite(nowMs)) {
      this.lastFallbackNowMs = null;
      return this.fallbackClockFlicks;
    }
    if (this.lastFallbackNowMs !== null && nowMs > this.lastFallbackNowMs) {
      const deltaFlicks = Math.round((nowMs - this.lastFallbackNowMs) * FLICKS_PER_MS);
      this.fallbackClockFlicks = Math.min(MAX_INT53, this.fallbackClockFlicks + deltaFlicks);
    }
    this.lastFallbackNowMs = nowMs;
    return this.fallbackClockFlicks;
  }

  public resetFallbackClock(originFlicks: number): void {
    this.fallbackClockFlicks = originFlicks;
    this.lastFallbackNowMs = null;
    this.fallbackInitialized = true;
  }
}

/** Zero-allocation circular frame-time ring with preallocated sort scratch for `p50/p95/p99`. */
export class FrameTimeRing {
  private readonly samples: Float64Array;
  private readonly sortScratch: Float64Array;
  private readonly capacity: number;
  private writeIndex = 0;
  private count = 0;

  public constructor(capacity = DEFAULT_FRAME_TIME_RING_SIZE) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(`FrameTimeRing capacity must be positive integer, got ${capacity}.`);
    }
    this.capacity = capacity;
    this.samples = new Float64Array(capacity);
    this.sortScratch = new Float64Array(capacity);
  }

  public push(durationMs: number): void {
    const safe = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    this.samples[this.writeIndex] = safe;
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.count < this.capacity) this.count += 1;
  }

  public reset(): void {
    this.writeIndex = 0;
    this.count = 0;
  }

  public getStats(): FrameTimeStats {
    if (this.count === 0) {
      return { sampleCount: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
    }
    for (let i = 0; i < this.count; i += 1) {
      this.sortScratch[i] = this.samples[i] ?? 0;
    }
    const view = this.sortScratch.subarray(0, this.count);
    view.sort();
    return {
      sampleCount: this.count,
      p50Ms: pickPercentile(view, 0.5),
      p95Ms: pickPercentile(view, 0.95),
      p99Ms: pickPercentile(view, 0.99),
      maxMs: view[this.count - 1] ?? 0,
    };
  }
}

function pickPercentile(sorted: Float64Array, quantile: number): number {
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * quantile) - 1));
  return sorted[idx] ?? 0;
}
