import { describe, expect, it, vi } from "vitest";
import { PlaybackState } from "../../src/audio/worklet/types";
import { AudioStreamPump } from "../../src/playback/audio-pump";
import { PlaybackCoordinator } from "../../src/playback/controller";
import {
  type AcquiredVideoFrame,
  FLICKS_PER_MS,
  FLICKS_PER_SECOND,
  type IAudioClockReader,
  type IAudioMixerPort,
  type IAudioSabProducerPort,
  type ICompositorPort,
  type IVideoFrameProvider,
  type PlaybackClipDescriptor,
  PlaybackDisposedError,
} from "../../src/playback/types";

function makeClip(speed = 1.0, startS = 0, durS = 20, srcInS = 0): PlaybackClipDescriptor {
  return {
    clipId: "c0",
    timelineStartFlicks: startS * FLICKS_PER_SECOND,
    timelineDurationFlicks: durS * FLICKS_PER_SECOND,
    sourceInFlicks: srcInS * FLICKS_PER_SECOND,
    speedMultiplier: speed,
    layerInput: { layerId: "l0", opacity: 1 },
  };
}

function makeFakeClock(initialFlicks = 0) {
  let currentFlicks = initialFlicks;
  let synced = true;
  let epoch = 1;
  const reader: IAudioClockReader = {
    clockMode: "sab-atomic",
    sampleRateHz: 48_000,
    getClockSnapshot: () => ({
      rawPlayheadFrame: Math.round((currentFlicks / FLICKS_PER_SECOND) * 48_000),
      originFrame: 0,
      latencyFrames: 0,
      compensatedFrame: Math.round((currentFlicks / FLICKS_PER_SECOND) * 48_000),
      compensatedFlicks: currentFlicks,
      epoch,
      synced,
      playbackState: PlaybackState.Playing,
      underrunCount: 0,
      sampleRateHz: 48_000,
    }),
    getPlayheadFlicks: () => currentFlicks,
  };
  return {
    reader,
    setFlicks: (f: number) => {
      currentFlicks = f;
    },
    setSynced: (s: boolean) => {
      synced = s;
    },
    bumpEpoch: (newFlicks: number) => {
      epoch += 1;
      currentFlicks = newFlicks;
    },
  };
}

describe("AudioStreamPump (separate sourceReadFrame vs sabOutputFrame & epoch safety)", () => {
  it("advances sourceReadFrame by consumedInputFrames (2x consumes 2x source frames) and resets on epoch bump", () => {
    let targetEpoch = 1;
    let freeFrames = 4_096;
    const begunEpochs: number[] = [];
    let writtenTotal = 0;

    const producer: IAudioSabProducerPort = {
      getTargetEpoch: () => targetEpoch,
      getFreeFrames: () => freeFrames,
      beginSeekEpoch: (ep) => {
        begunEpochs.push(ep);
      },
      writeChunk: (chunk, offset = 0) => {
        const take = Math.min(chunk.frameCount - offset, freeFrames);
        freeFrames -= take;
        writtenTotal += take;
        return take;
      },
    };

    const mixer: IAudioMixerPort = {
      sampleRateHz: 48_000,
      mixSourceWindow: ({ sourceStartFrame, frameCount }) => {
        const left = new Float32Array(frameCount);
        const right = new Float32Array(frameCount);
        for (let i = 0; i < frameCount; i += 1) {
          const s = Math.sin((2 * Math.PI * 440 * (sourceStartFrame + i)) / 48_000);
          left[i] = s;
          right[i] = s;
        }
        return { left, right, frameCount, startFrame: sourceStartFrame, sampleRateHz: 48_000 };
      },
    };

    const pump = new AudioStreamPump({ producer, mixer, speedMultiplier: 2.0 });
    pump.pump(0);
    expect(begunEpochs).toEqual([1]);
    expect(writtenTotal).toBeGreaterThan(0);
    // At 2.0x, sourceReadFrame advances roughly 2x faster than sabOutputFrame.
    const cursors = pump.getCursors();
    expect(cursors.sourceReadFrame).toBeGreaterThan(cursors.sabOutputFrame * 1.4);

    // Seek epoch bump resets both cursors cleanly and calls beginSeekEpoch immediately.
    targetEpoch = 2;
    freeFrames = 4_096;
    pump.pump(10_000);
    expect(begunEpochs).toEqual([1, 2]);
    expect(pump.getCursors().epoch).toBe(2);
  });

  it("mutes cleanly outside WSOLA audible range (e.g. 64x) without throwing", () => {
    let wroteFrames = 0;
    const producer: IAudioSabProducerPort = {
      getTargetEpoch: () => 1,
      getFreeFrames: () => 1_024,
      beginSeekEpoch: () => {},
      writeChunk: (chunk) => {
        wroteFrames += chunk.frameCount;
        return chunk.frameCount;
      },
    };
    const mixer: IAudioMixerPort = {
      sampleRateHz: 48_000,
      mixSourceWindow: ({ frameCount, sourceStartFrame }) => ({
        left: new Float32Array(frameCount).fill(0.5),
        right: new Float32Array(frameCount).fill(0.5),
        frameCount,
        startFrame: sourceStartFrame,
        sampleRateHz: 48_000,
      }),
    };
    const pump = new AudioStreamPump({ producer, mixer, speedMultiplier: 64.0 });
    pump.pump(0);
    expect(wroteFrames).toBeGreaterThan(0);
    expect(pump.isAudioMutedForExtremeSpeed()).toBe(true);
  });
});

describe("PlaybackCoordinator (60fps slaving, lease release, resync cooldown)", () => {
  it("releases texture leases in try/finally even if compositor throws, and guards resync-seek thrashing", () => {
    const clock = makeFakeClock(5 * FLICKS_PER_SECOND);
    let activeLeases = 0;
    let frameOffsetFlicks = 0;
    const resyncSpy = vi.fn();

    const frameProvider: IVideoFrameProvider = {
      acquireFrameAtSourcePts: (_clipId, sourcePts) => {
        activeLeases += 1;
        let released = false;
        const frame: AcquiredVideoFrame = {
          frameSourcePtsFlicks: sourcePts + frameOffsetFlicks,
          lease: {
            texture: {
              width: 1280,
              height: 720,
              format: "rgba8unorm",
              createView: () => ({}),
              destroy: () => {},
            },
            cacheKey: {
              assetSha256: "abc",
              variant: "proxy",
              ptsFlicks: sourcePts,
              format: "rgba8unorm",
            },
            release: () => {
              if (!released) {
                released = true;
                activeLeases -= 1;
              }
            },
          },
        };
        return frame;
      },
      requestKeyframeResync: resyncSpy,
    };

    let shouldThrow = true;
    const compositor: ICompositorPort = {
      renderFrame: () => {
        if (shouldThrow) throw new Error("transient GPU error");
      },
    };

    const coordinator = new PlaybackCoordinator({
      clockReader: clock.reader,
      frameProvider,
      compositor,
      targetTexture: {
        width: 1920,
        height: 1080,
        format: "rgba8unorm",
        createView: () => ({}),
        destroy: () => {},
      },
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      resyncCooldownMs: 200,
    });

    const clips = [makeClip(1.0, 0, 30, 0)];
    expect(() => coordinator.tick(0, clips)).toThrow("transient GPU error");
    expect(activeLeases).toBe(0);

    // Lag > 250 ms triggers exactly ONE resync-seek inside the 200 ms cooldown window.
    shouldThrow = false;
    frameOffsetFlicks = -400 * FLICKS_PER_MS;
    coordinator.tick(100, clips);
    coordinator.tick(116, clips);
    coordinator.tick(132, clips);
    expect(resyncSpy).toHaveBeenCalledTimes(1);

    // After cooldown expires, another resync may fire.
    coordinator.tick(320, clips);
    expect(resyncSpy).toHaveBeenCalledTimes(2);

    // Simulate 1,000 smooth on-time 60 fps ticks confirming p99 <= 16.6 ms & 0 leaks.
    frameOffsetFlicks = 0;
    for (let i = 0; i < 1_000; i += 1) {
      clock.setFlicks(5 * FLICKS_PER_SECOND + i * 16 * FLICKS_PER_MS);
      coordinator.tick(400 + i * 16.6, clips);
    }
    const metrics = coordinator.getMetrics();
    expect(metrics.presentedFrames).toBe(1_000);
    expect(metrics.activeLeases).toBe(0);
    expect(metrics.frameTimes.p99Ms).toBeLessThanOrEqual(16.6);

    coordinator.dispose();
    expect(() => coordinator.tick(20_000, clips)).toThrow(PlaybackDisposedError);
  });

  it("handles speed-switch rewind, non-1x +-15ms sync, unsynced hold, audioUnavailable seek, and per-clip catchupStreak", () => {
    // 1. AudioStreamPump speed switch rewinds buffered input & clears stale pending.
    let freeFrames = 1_024;
    const producer: IAudioSabProducerPort = {
      getTargetEpoch: () => 1,
      getFreeFrames: () => freeFrames,
      beginSeekEpoch: () => {},
      writeChunk: (chunk, offset = 0) => {
        const take = Math.min(chunk.frameCount - offset, freeFrames);
        freeFrames -= take;
        return take;
      },
    };
    const mixer: IAudioMixerPort = {
      sampleRateHz: 48_000,
      mixSourceWindow: ({ frameCount, sourceStartFrame }) => ({
        left: new Float32Array(frameCount).fill(0.1),
        right: new Float32Array(frameCount).fill(0.1),
        frameCount,
        startFrame: sourceStartFrame,
        sampleRateHz: 48_000,
      }),
    };
    const pump = new AudioStreamPump({ producer, mixer, speedMultiplier: 2.0 });
    pump.pump(0, 500);
    expect(pump.getCursors().sabOutputFrame).toBe(1_524);
    pump.setSpeedMultiplier(1.0);
    expect(pump.getCursors().pendingFrames).toBe(0);
    // Exact delivered source position at 2.0x for 1,024 accepted output frames == 2,048 (0-frame skip).
    expect(pump.getCursors().sourceReadFrame).toBe(2_048);

    // 16.0x speed switch also snaps strictly to acceptedOutput * 16 (512 * 16 == 8,192).
    let fastFree = 512;
    const fastPump = new AudioStreamPump({
      producer: {
        getTargetEpoch: () => 1,
        getFreeFrames: () => fastFree,
        beginSeekEpoch: () => {},
        writeChunk: (chunk, offset = 0) => {
          const take = Math.min(chunk.frameCount - offset, fastFree);
          fastFree -= take;
          return take;
        },
      },
      mixer,
      speedMultiplier: 16.0,
    });
    fastPump.pump(0, 0);
    fastPump.setSpeedMultiplier(1.0);
    expect(fastPump.getCursors().sourceReadFrame).toBe(8_192);

    // 2. Non-1.0x (2.0x) timeline-space sync, unsynced hold, per-clip catchupStreak isolation.
    const clock = makeFakeClock(4 * FLICKS_PER_SECOND);
    const resyncSpy = vi.fn();
    const lateClip = makeClip(2.0, 0, 20, 10);
    const onTimeClip: PlaybackClipDescriptor = {
      ...makeClip(1.0, 0, 20, 0),
      clipId: "c1",
    };
    const frameProvider: IVideoFrameProvider = {
      acquireFrameAtSourcePts: (clipId, sourcePts) => ({
        // 2x clip lags by 60ms source (= 30ms timeline, > 15ms drop-catchup); c1 stays on-time.
        frameSourcePtsFlicks: clipId === "c0" ? sourcePts - 60 * FLICKS_PER_MS : sourcePts,
        lease: {
          texture: {
            width: 1280,
            height: 720,
            format: "rgba8unorm",
            createView: () => ({}),
            destroy: () => {},
          },
          cacheKey: {
            assetSha256: clipId,
            variant: "proxy",
            ptsFlicks: sourcePts,
            format: "rgba8unorm",
          },
          release: () => {},
        },
      }),
      requestKeyframeResync: resyncSpy,
    };
    const coordinator = new PlaybackCoordinator({
      clockReader: clock.reader,
      frameProvider,
      compositor: { renderFrame: () => {} },
      targetTexture: {
        width: 1920,
        height: 1080,
        format: "rgba8unorm",
        createView: () => ({}),
        destroy: () => {},
      },
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      maxCatchupFrames: 3,
      resyncCooldownMs: 0,
    });

    // Unsynced holds cleanly.
    clock.setSynced(false);
    coordinator.tick(0, [lateClip, onTimeClip]);
    expect(coordinator.getMetrics().heldFrames).toBe(1);

    // Per-clip streak escalates even while c1 is on-time every tick.
    clock.setSynced(true);
    coordinator.tick(16, [lateClip, onTimeClip]);
    coordinator.tick(32, [lateClip, onTimeClip]);
    coordinator.tick(48, [lateClip, onTimeClip]);
    expect(resyncSpy).toHaveBeenCalledTimes(1);

    // 3. audioUnavailable fallback clock honors epoch bumps & explicit seekToFlicks().
    const fb = new PlaybackCoordinator({
      clockReader: clock.reader,
      frameProvider,
      compositor: { renderFrame: () => {} },
      targetTexture: {
        width: 1920,
        height: 1080,
        format: "rgba8unorm",
        createView: () => ({}),
        destroy: () => {},
      },
      canvasWidthPx: 1920,
      canvasHeightPx: 1080,
      audioUnavailable: true,
    });
    fb.tick(100, [onTimeClip]);
    expect(fb.getMetrics().lastClockFlicks).toBe(4 * FLICKS_PER_SECOND);
    clock.bumpEpoch(12 * FLICKS_PER_SECOND);
    fb.tick(116, [onTimeClip]);
    expect(fb.getMetrics().lastClockFlicks).toBe(12 * FLICKS_PER_SECOND);
    fb.seekToFlicks(2 * FLICKS_PER_SECOND);
    expect(fb.getMetrics().lastClockFlicks).toBe(2 * FLICKS_PER_SECOND);
    fb.dispose();
  });
});
