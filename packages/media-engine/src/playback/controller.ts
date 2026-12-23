import { PlaybackState } from "../audio/worklet/types";
import type { FrameRenderRequest } from "../gpu/types";
import {
  FrameTimeRing,
  mapSourceToTimelinePtsFlicks,
  mapTimelineToSourcePtsFlicks,
  VideoPtsSlaver,
} from "./pts-slaver";
import {
  type ClockSnapshot,
  DEFAULT_MAX_CATCHUP_FRAMES,
  DEFAULT_RESYNC_COOLDOWN_MS,
  DEFAULT_RESYNC_THRESHOLD_MS,
  FLICKS_PER_MS,
  type IAudioClockReader,
  type ICompositorPort,
  type ITextureLease,
  type IVideoFrameProvider,
  type PlaybackClipDescriptor,
  type PlaybackCoordinatorOptions,
  PlaybackDisposedError,
  type PlaybackMetrics,
} from "./types";

/**
 * Zero-React-render playback coordinator (`T-017`).
 * Slaves video presentation to `T-016`'s atomic audio clock within `±15 ms` (real playback time),
 * maps constant-speed clip source PTS (`T-002` `[0.0625, 64.0]`), guards recovery seeks with a
 * cooldown against slow-decoder thrashing, and releases every `ITextureLease` in `try/finally`.
 */
export class PlaybackCoordinator {
  private readonly clockReader: IAudioClockReader;
  private readonly frameProvider: IVideoFrameProvider;
  private readonly compositor: ICompositorPort;
  private readonly targetTexture: FrameRenderRequest["targetTexture"];
  private readonly canvasWidthPx: number;
  private readonly canvasHeightPx: number;
  private readonly audioUnavailable: boolean;
  private readonly resyncCooldownMs: number;
  private readonly maxCatchupFrames: number;

  private readonly slaver: VideoPtsSlaver;
  private readonly frameTimes = new FrameTimeRing();
  private disposed = false;

  private lastResyncNowMs = Number.NEGATIVE_INFINITY;
  private lastEpoch = -1;
  private readonly catchupStreaks = new Map<string, number>();
  private ticks = 0;
  private presentedFrames = 0;
  private heldFrames = 0;
  private droppedFrames = 0;
  private resyncCount = 0;
  private lastDriftFlicks = 0;
  private lastClockFlicks = 0;
  private activeLeases = 0;

  public constructor(options: PlaybackCoordinatorOptions) {
    this.clockReader = options.clockReader;
    this.frameProvider = options.frameProvider;
    this.compositor = options.compositor;
    this.targetTexture = options.targetTexture;
    this.canvasWidthPx = options.canvasWidthPx;
    this.canvasHeightPx = options.canvasHeightPx;
    this.audioUnavailable = options.audioUnavailable ?? false;
    this.resyncCooldownMs = options.resyncCooldownMs ?? DEFAULT_RESYNC_COOLDOWN_MS;
    this.maxCatchupFrames = options.maxCatchupFrames ?? DEFAULT_MAX_CATCHUP_FRAMES;
    const resyncThresholdMs = options.resyncThresholdMs ?? DEFAULT_RESYNC_THRESHOLD_MS;
    this.slaver = new VideoPtsSlaver({
      resyncThresholdFlicks: resyncThresholdMs * FLICKS_PER_MS,
    });
  }

  public tick(nowMs: number, clips: readonly PlaybackClipDescriptor[]): void {
    if (this.disposed) throw new PlaybackDisposedError();
    const wallStartMs = getWallNowMs();
    this.ticks += 1;

    const clock = this.clockReader.getClockSnapshot();
    if (clock.epoch !== this.lastEpoch) {
      this.handleEpochChange(clock);
    }
    const masterClockFlicks = this.resolveMasterClockFlicks(nowMs, clock);
    this.lastClockFlicks = masterClockFlicks;

    if (!this.audioUnavailable && !clock.synced) {
      this.heldFrames += 1;
      this.lastDriftFlicks = 0;
      this.frameTimes.push(Math.max(0, getWallNowMs() - wallStartMs));
      return;
    }

    const leases: ITextureLease[] = [];
    let bodyFailed = false;
    try {
      this.runActiveClipsAndPresent(nowMs, clips, masterClockFlicks, leases);
    } catch (err) {
      bodyFailed = true;
      throw err;
    } finally {
      const releaseError = this.releaseAllLeases(leases);
      this.frameTimes.push(Math.max(0, getWallNowMs() - wallStartMs));
      if (!bodyFailed && releaseError !== null) {
        this.reportReleaseError(releaseError);
      }
    }
  }

  private runActiveClipsAndPresent(
    nowMs: number,
    clips: readonly PlaybackClipDescriptor[],
    masterClockFlicks: number,
    leases: ITextureLease[],
  ): void {
    const layers: Array<FrameRenderRequest["layers"][number]> = [];
    const flags = { present: false, hold: false, drop: false };
    for (const clip of clips) {
      if (!isClipActiveAtTimeline(clip, masterClockFlicks)) continue;
      this.evaluateActiveClip(clip, nowMs, masterClockFlicks, leases, layers, flags);
    }
    this.finalizeTick(layers, flags);
  }

  private releaseAllLeases(leases: readonly ITextureLease[]): unknown {
    let firstError: unknown = null;
    for (const lease of leases) {
      try {
        lease.release();
      } catch (err) {
        firstError ??= err;
      } finally {
        this.activeLeases -= 1;
      }
    }
    return firstError;
  }

  private reportReleaseError(err: unknown): void {
    throw err;
  }

  private evaluateActiveClip(
    clip: PlaybackClipDescriptor,
    nowMs: number,
    masterClockFlicks: number,
    leases: ITextureLease[],
    layers: Array<FrameRenderRequest["layers"][number]>,
    flags: { present: boolean; hold: boolean; drop: boolean },
  ): void {
    const sourcePts = mapTimelineToSourcePtsFlicks(
      masterClockFlicks,
      clip.timelineStartFlicks,
      clip.sourceInFlicks,
      clip.speedMultiplier,
    );
    const frame = this.frameProvider.acquireFrameAtSourcePts(clip.clipId, sourcePts);
    if (frame === null) {
      flags.hold = true;
      return;
    }
    leases.push(frame.lease);
    this.activeLeases += 1;
    const timelinePts = mapSourceToTimelinePtsFlicks(
      frame.frameSourcePtsFlicks,
      clip.timelineStartFlicks,
      clip.sourceInFlicks,
      clip.speedMultiplier,
    );
    const decision = this.slaver.evaluateAgainstMaster(timelinePts, masterClockFlicks);
    this.lastDriftFlicks = decision.driftFlicks;
    this.applySlaverDecision(decision.action, nowMs, clip, sourcePts, frame.lease, layers, flags);
  }

  private applySlaverDecision(
    action: "present" | "hold" | "drop-catchup" | "resync-seek",
    nowMs: number,
    clip: PlaybackClipDescriptor,
    sourcePts: number,
    lease: ITextureLease,
    layers: Array<FrameRenderRequest["layers"][number]>,
    flags: { present: boolean; hold: boolean; drop: boolean },
  ): void {
    if (action === "resync-seek") {
      this.maybeTriggerResync(nowMs, clip.clipId, sourcePts);
      flags.drop = true;
      return;
    }
    if (action === "drop-catchup") {
      const nextStreak = (this.catchupStreaks.get(clip.clipId) ?? 0) + 1;
      if (nextStreak >= this.maxCatchupFrames) {
        this.maybeTriggerResync(nowMs, clip.clipId, sourcePts);
        this.catchupStreaks.set(clip.clipId, 0);
      } else {
        this.catchupStreaks.set(clip.clipId, nextStreak);
      }
      flags.drop = true;
      return;
    }
    if (action === "hold") {
      flags.hold = true;
      return;
    }
    this.catchupStreaks.set(clip.clipId, 0);
    flags.present = true;
    layers.push({ ...clip.layerInput, texture: lease.texture });
  }

  private finalizeTick(
    layers: Array<FrameRenderRequest["layers"][number]>,
    flags: { present: boolean; hold: boolean; drop: boolean },
  ): void {
    if (flags.present && layers.length > 0) {
      this.compositor.renderFrame({
        targetTexture: this.targetTexture,
        canvasWidthPx: this.canvasWidthPx,
        canvasHeightPx: this.canvasHeightPx,
        layers,
      });
      this.presentedFrames += 1;
    } else if (flags.drop) {
      this.droppedFrames += 1;
    } else if (flags.hold) {
      this.heldFrames += 1;
    }
  }

  public getMetrics(): PlaybackMetrics {
    return {
      ticks: this.ticks,
      presentedFrames: this.presentedFrames,
      heldFrames: this.heldFrames,
      droppedFrames: this.droppedFrames,
      resyncCount: this.resyncCount,
      lastDriftFlicks: this.lastDriftFlicks,
      lastClockFlicks: this.lastClockFlicks,
      activeLeases: this.activeLeases,
      frameTimes: this.frameTimes.getStats(),
    };
  }

  /** Explicitly resets playback fallback clock & per-clip streak state on user seek. */
  public seekToFlicks(originFlicks: number): void {
    if (this.disposed) throw new PlaybackDisposedError();
    if (!Number.isSafeInteger(originFlicks)) {
      throw new RangeError(`originFlicks must be a safe int53 integer, got ${originFlicks}.`);
    }
    this.slaver.resetFallbackClock(originFlicks);
    this.catchupStreaks.clear();
    this.lastResyncNowMs = Number.NEGATIVE_INFINITY;
    this.lastClockFlicks = originFlicks;
  }

  public dispose(): void {
    this.disposed = true;
    this.catchupStreaks.clear();
    this.frameTimes.reset();
  }

  private handleEpochChange(clock: ClockSnapshot): void {
    this.lastEpoch = clock.epoch;
    this.catchupStreaks.clear();
    this.lastResyncNowMs = Number.NEGATIVE_INFINITY;
    if (this.audioUnavailable) {
      this.slaver.resetFallbackClock(clock.compensatedFlicks);
    }
  }

  private resolveMasterClockFlicks(nowMs: number, clock: ClockSnapshot): number {
    if (this.audioUnavailable) {
      return this.slaver.advanceFallbackClock(
        nowMs,
        clock.playbackState === PlaybackState.Playing,
        clock.compensatedFlicks,
      );
    }
    return clock.compensatedFlicks;
  }

  private maybeTriggerResync(nowMs: number, clipId: string, sourcePts: number): void {
    if (nowMs - this.lastResyncNowMs < this.resyncCooldownMs) return;
    this.lastResyncNowMs = nowMs;
    this.resyncCount += 1;
    this.frameProvider.requestKeyframeResync?.(clipId, sourcePts);
  }
}

function isClipActiveAtTimeline(clip: PlaybackClipDescriptor, timelineFlicks: number): boolean {
  return (
    timelineFlicks >= clip.timelineStartFlicks &&
    timelineFlicks < clip.timelineStartFlicks + clip.timelineDurationFlicks
  );
}

function getWallNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}
