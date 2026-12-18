import {
  type ClockSnapshot,
  DEFAULT_RING_CAPACITY_FRAMES,
  framesToFlicks,
  type IAudioClockReader,
  type IMessagePortLike,
  MAX_INTERPOLATION_DRIFT_MS,
  type MainToWorkletMessage,
  PlaybackState,
  type StereoPcmChunk,
  type WorkletToMainMessage,
} from "./types";

function assertNonNegativeSafeInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, got ${value}.`);
  }
}

function assertPositiveSafeInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer, got ${value}.`);
  }
}

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/**
 * Main-thread / Media-Worker fallback bridge for `"message-port-chunks"` mode.
 * Always transfers fresh `.slice(0, frameCount)` copies so reusable T-015
 * staging `Float32Array` buffers are never detached.
 */
export class MessagePortAudioProducer {
  private readonly port: IMessagePortLike<WorkletToMainMessage, MainToWorkletMessage>;
  private readonly capacityFrames: number;
  private currentEpoch: number;
  private lastReportedFreeFrames: number;

  constructor(
    port: IMessagePortLike<WorkletToMainMessage, MainToWorkletMessage>,
    initialEpoch = 0,
    capacityFrames = DEFAULT_RING_CAPACITY_FRAMES,
  ) {
    assertNonNegativeSafeInt(initialEpoch, "initialEpoch");
    assertPositiveSafeInt(capacityFrames, "capacityFrames");
    this.port = port;
    this.capacityFrames = capacityFrames;
    this.currentEpoch = initialEpoch;
    this.lastReportedFreeFrames = capacityFrames;
  }

  getEpoch(): number {
    return this.currentEpoch;
  }

  getFreeFrames(): number {
    return this.lastReportedFreeFrames;
  }

  /**
   * Copies `chunk.left`/`chunk.right` into fresh transferable slices before
   * calling `postMessage`, keeping the caller's staging buffers attached.
   */
  sendPcmChunk(chunk: StereoPcmChunk, epoch: number = this.currentEpoch): void {
    assertNonNegativeSafeInt(epoch, "epoch");
    assertNonNegativeSafeInt(chunk.startFrame, "chunk.startFrame");
    assertNonNegativeSafeInt(chunk.frameCount, "chunk.frameCount");
    const frameCount = chunk.frameCount;
    if (frameCount === 0) return;
    if (frameCount > chunk.left.length || frameCount > chunk.right.length) {
      throw new RangeError(
        `chunk.frameCount (${frameCount}) exceeds channel buffer length (${chunk.left.length}/${chunk.right.length}).`,
      );
    }
    const leftCopy = chunk.left.slice(0, frameCount);
    const rightCopy = chunk.right.slice(0, frameCount);
    this.port.postMessage(
      {
        type: "pcm-chunk",
        epoch,
        startFrame: chunk.startFrame,
        frameCount,
        left: leftCopy,
        right: rightCopy,
      },
      [leftCopy.buffer, rightCopy.buffer],
    );
  }

  sendSeek(epoch: number, originFrame: number): void {
    assertNonNegativeSafeInt(epoch, "epoch");
    assertNonNegativeSafeInt(originFrame, "originFrame");
    this.currentEpoch = epoch;
    this.lastReportedFreeFrames = this.capacityFrames;
    this.port.postMessage({ type: "seek", epoch, originFrame });
  }

  sendPlaybackState(state: PlaybackState): void {
    this.port.postMessage({ type: "playback-state", state });
  }

  sendGain(gainQ16: number, ceilingQ16: number): void {
    this.port.postMessage({ type: "gain", gainQ16, ceilingQ16 });
  }

  /** Updates cached backpressure only when `ack.epoch === currentEpoch`. */
  handleWorkletMessage(message: WorkletToMainMessage): boolean {
    if (message.type !== "clock-ack" || message.epoch !== this.currentEpoch) {
      return false;
    }
    this.lastReportedFreeFrames = clampNonNegativeInt(message.freeFrames);
    return true;
  }
}

export interface InterpolatedClockReaderOptions {
  readonly sampleRateHz: number;
  readonly nowMs?: () => number;
  readonly maxDriftMs?: number;
}

/**
 * Fallback playhead clock (`"raf-interpolated"`) driven by `clock-ack` messages.
 * Rejects stale epochs, freezes extrapolation when paused/stopped, and caps
 * forward drift at `<= MAX_INTERPOLATION_DRIFT_MS` (`250 ms`).
 */
export class InterpolatedClockReader implements IAudioClockReader {
  readonly clockMode = "raf-interpolated" as const;
  readonly sampleRateHz: number;

  private readonly nowMs: () => number;
  private readonly maxDriftMs: number;
  private currentEpoch = 0;
  private originFrame = 0;
  private lastAckFrame = 0;
  private lastAckTimeMs = 0;
  private hasAck = false;
  private latencyFrames = 0;
  private playbackState: PlaybackState = PlaybackState.Stopped;
  private underrunCount = 0;

  constructor(options: InterpolatedClockReaderOptions) {
    assertPositiveSafeInt(options.sampleRateHz, "sampleRateHz");
    this.sampleRateHz = options.sampleRateHz;
    this.nowMs = options.nowMs ?? (() => performance.now());
    const driftMs = options.maxDriftMs ?? MAX_INTERPOLATION_DRIFT_MS;
    if (!Number.isFinite(driftMs) || driftMs < 0) {
      throw new RangeError(`maxDriftMs must be a non-negative finite number, got ${driftMs}.`);
    }
    this.maxDriftMs = Math.min(driftMs, MAX_INTERPOLATION_DRIFT_MS);
  }

  handleWorkletMessage(message: WorkletToMainMessage): boolean {
    if (message.type !== "clock-ack" || message.epoch !== this.currentEpoch) {
      return false;
    }
    if (!Number.isFinite(message.playheadFrame)) {
      return false;
    }
    this.lastAckFrame = clampNonNegativeInt(message.playheadFrame);
    this.lastAckTimeMs = this.nowMs();
    this.hasAck = true;
    this.underrunCount = clampNonNegativeInt(message.underrunCount);
    return true;
  }

  setSeekTarget(epoch: number, originFrame: number): void {
    assertNonNegativeSafeInt(epoch, "epoch");
    assertNonNegativeSafeInt(originFrame, "originFrame");
    this.currentEpoch = epoch;
    this.originFrame = originFrame;
    this.lastAckFrame = originFrame;
    this.lastAckTimeMs = this.nowMs();
    this.hasAck = false;
  }

  setPlaybackState(state: PlaybackState): void {
    if (this.playbackState === PlaybackState.Playing && state !== PlaybackState.Playing) {
      if (this.hasAck) {
        this.lastAckFrame = this.computeRawPlayheadFrame();
      }
      this.lastAckTimeMs = this.nowMs();
    } else if (this.playbackState !== PlaybackState.Playing && state === PlaybackState.Playing) {
      this.lastAckTimeMs = this.nowMs();
    }
    this.playbackState = state;
  }

  setLatencyFrames(latencyFrames: number): void {
    this.latencyFrames = Number.isFinite(latencyFrames)
      ? Math.max(0, Math.round(latencyFrames))
      : 0;
  }

  getClockSnapshot(): ClockSnapshot {
    const rawPlayheadFrame = this.computeRawPlayheadFrame();
    const compensatedFrame = Math.max(this.originFrame, rawPlayheadFrame - this.latencyFrames);
    return {
      rawPlayheadFrame,
      originFrame: this.originFrame,
      latencyFrames: this.latencyFrames,
      compensatedFrame,
      compensatedFlicks: framesToFlicks(compensatedFrame, this.sampleRateHz),
      epoch: this.currentEpoch,
      synced: this.hasAck,
      playbackState: this.playbackState,
      underrunCount: this.underrunCount,
      sampleRateHz: this.sampleRateHz,
    };
  }

  getPlayheadFlicks(): number {
    return this.getClockSnapshot().compensatedFlicks;
  }

  private computeRawPlayheadFrame(): number {
    if (this.playbackState !== PlaybackState.Playing || !this.hasAck) {
      return this.lastAckFrame;
    }
    const elapsedMs = this.nowMs() - this.lastAckTimeMs;
    const clampedElapsedMs = Math.min(Math.max(0, elapsedMs), this.maxDriftMs);
    const deltaFrames = Math.round((clampedElapsedMs / 1000) * this.sampleRateHz);
    return this.lastAckFrame + deltaFrames;
  }
}
