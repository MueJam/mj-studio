import { describe, expect, it, vi } from "vitest";
import {
  computeCompensatedLatencyFrames,
  MainThreadAudioController,
} from "../../../src/audio/worklet/audio-engine-controller";
import {
  InterpolatedClockReader,
  MessagePortAudioProducer,
} from "../../../src/audio/worklet/message-port-bridge";
import {
  type AudioRingConfig,
  type AudioWorkletNodeCreateOptions,
  type ClockSnapshot,
  framesToFlicks,
  type IAudioContextPort,
  type IAudioSabControlPort,
  type IAudioWorkletHostEnv,
  type IAudioWorkletNodePort,
  type IMessagePortLike,
  MAX_INTERPOLATION_DRIFT_MS,
  type MainToWorkletMessage,
  PlaybackState,
  type StereoPcmChunk,
  type WorkletToMainMessage,
} from "../../../src/audio/worklet/types";

function createFakePort() {
  const sent: Array<{ message: MainToWorkletMessage; transfer: Transferable[] | undefined }> = [];
  const port: IMessagePortLike<WorkletToMainMessage, MainToWorkletMessage> = {
    onmessage: null,
    postMessage: (message, transfer) => void sent.push({ message, transfer }),
  };
  return { port, sent };
}

function createFakeSabControl(config: AudioRingConfig) {
  const state = {
    epoch: 0,
    originFrame: 0,
    playheadFrame: 0,
    latencyFrames: 0,
    playbackState: PlaybackState.Stopped as PlaybackState,
    gainQ16: 65_536,
    ceilingQ16: 58_409,
    synced: true,
  };
  const control: IAudioSabControlPort & { state: typeof state } = {
    capacityFrames: config.capacityFrames,
    sampleRateHz: config.sampleRateHz,
    state,
    getEpoch: () => state.epoch,
    setOriginAndBumpEpoch: (originFrame) => {
      state.originFrame = originFrame;
      state.epoch += 1;
      return state.epoch;
    },
    setPlaybackState: (next) => {
      state.playbackState = next;
    },
    setLatencyFrames: (frames) => {
      state.latencyFrames = frames;
    },
    setGainAndCeilingQ16: (gainQ16, ceilingQ16) => {
      state.gainQ16 = gainQ16;
      state.ceilingQ16 = ceilingQ16;
    },
    readClockSnapshot: (): ClockSnapshot => {
      const comp = Math.max(state.originFrame, state.playheadFrame - state.latencyFrames);
      return {
        rawPlayheadFrame: state.playheadFrame,
        originFrame: state.originFrame,
        latencyFrames: state.latencyFrames,
        compensatedFrame: comp,
        compensatedFlicks: framesToFlicks(comp, config.sampleRateHz),
        epoch: state.epoch,
        synced: state.synced,
        playbackState: state.playbackState,
        underrunCount: 0,
        sampleRateHz: config.sampleRateHz,
      };
    },
  };
  return control;
}

function makeContext(overrides: Partial<IAudioContextPort> = {}): IAudioContextPort {
  return {
    state: "running",
    sampleRate: 48_000,
    currentTime: 2.0,
    baseLatency: 0.01,
    outputLatency: 0.02,
    destination: { id: "dest" },
    getOutputTimestamp: () => ({ contextTime: 1.9, performanceTime: 950 }),
    resume: async () => {},
    suspend: async () => {},
    close: async () => {},
    ...overrides,
  };
}

function createFakeEnv(opts?: {
  isMainThread?: boolean;
  negotiatedSampleRateHz?: number;
  contextState?: IAudioContextPort["state"];
  baseLatency?: number;
  outputLatency?: number;
  includeSab?: boolean;
}) {
  let ctxState: IAudioContextPort["state"] = opts?.contextState ?? "running";
  let lastNodeOptions: AudioWorkletNodeCreateOptions | null = null;
  let lastSabConfig: AudioRingConfig | null = null;
  let lastSabControl: ReturnType<typeof createFakeSabControl> | null = null;
  const fakePort = createFakePort();
  const addModule = vi.fn(async (_url: string) => {});
  const resume = vi.fn(async () => {
    ctxState = "running";
  });
  const suspend = vi.fn(async () => {
    ctxState = "suspended";
  });
  const close = vi.fn(async () => {
    ctxState = "closed";
  });
  const disconnect = vi.fn();
  const context = makeContext({
    sampleRate: opts?.negotiatedSampleRateHz ?? 48_000,
    baseLatency: opts?.baseLatency ?? 0.01,
    outputLatency: opts?.outputLatency ?? 0.02,
    audioWorklet: { addModule },
    resume,
    suspend,
    close,
  });
  Object.defineProperty(context, "state", { get: () => ctxState, configurable: true });
  const node: IAudioWorkletNodePort = { port: fakePort.port, connect: vi.fn(), disconnect };
  const createAudioContext = vi.fn((_rate: number) => context);
  const createWorkletNode = vi.fn(
    (_c: IAudioContextPort, _n: string, o: AudioWorkletNodeCreateOptions) => {
      lastNodeOptions = o;
      return node;
    },
  );
  const sabHooks =
    (opts?.includeSab ?? true)
      ? {
          createSab: (config: AudioRingConfig) => {
            lastSabConfig = config;
            return new SharedArrayBuffer(128 + config.capacityFrames * 8);
          },
          attachSabControl: (_sab: SharedArrayBuffer, config: AudioRingConfig) => {
            lastSabControl = createFakeSabControl(config);
            return lastSabControl;
          },
        }
      : {};
  const env: IAudioWorkletHostEnv = {
    isMainThread: opts?.isMainThread ?? true,
    nowMs: () => 1000,
    createAudioContext,
    createWorkletNode,
    ...sabHooks,
  };
  return {
    env,
    addModule,
    resume,
    suspend,
    close,
    disconnect,
    createAudioContext,
    getLastNodeOptions: () => lastNodeOptions,
    getLastSabConfig: () => lastSabConfig,
    getLastSabControl: () => lastSabControl,
  };
}

describe("MainThreadAudioController", () => {
  it("rejects non-main-thread construction loudly", () => {
    const fake = createFakeEnv({ isMainThread: false });
    expect(
      () => new MainThreadAudioController({ env: fake.env, audioTransport: "sab-ring" }),
    ).toThrow(/main thread/i);
  });

  it("routes sab-ring, message-port-chunks, and audio-unavailable modes", async () => {
    const sabFake = createFakeEnv({ includeSab: true });
    const sabCtl = new MainThreadAudioController({
      env: sabFake.env,
      audioTransport: "sab-ring",
      capacityFrames: 4096,
      workletModuleUrl: "/worklet.js",
    });
    await sabCtl.init();
    expect(sabCtl.getTransportMode()).toBe("sab-ring");
    expect(sabCtl.clockMode).toBe("sab-atomic");
    expect(sabCtl.getSharedArrayBuffer()).toBeInstanceOf(SharedArrayBuffer);
    expect(sabCtl.getMessagePortProducer()).toBeNull();
    expect(sabFake.addModule).toHaveBeenCalledWith("/worklet.js");

    const mpFake = createFakeEnv({ includeSab: false });
    const mpCtl = new MainThreadAudioController({
      env: mpFake.env,
      audioTransport: "message-port-chunks",
      capacityFrames: 4096,
    });
    await mpCtl.init();
    expect(mpCtl.getTransportMode()).toBe("message-port-chunks");
    expect(mpCtl.clockMode).toBe("raf-interpolated");
    expect(mpCtl.getSharedArrayBuffer()).toBeNull();
    expect(mpCtl.getMessagePortProducer()).not.toBeNull();

    const noneFake = createFakeEnv();
    const noneCtl = new MainThreadAudioController({
      env: noneFake.env,
      audioTransport: "audio-unavailable",
    });
    await noneCtl.init();
    expect(noneCtl.getTransportMode()).toBe("audio-unavailable");
    expect(noneFake.createAudioContext).not.toHaveBeenCalled();
    expect(noneCtl.getClockSnapshot().synced).toBe(false);
  });

  it("downgrades sab-ring to message-port-chunks when SharedArrayBuffer is unavailable", async () => {
    const fake = createFakeEnv({ includeSab: true });
    const originalSab = globalThis.SharedArrayBuffer;
    const setSab = (value: unknown) =>
      Object.defineProperty(globalThis, "SharedArrayBuffer", {
        value,
        configurable: true,
        writable: true,
      });
    try {
      setSab(undefined);
      const ctl = new MainThreadAudioController({
        env: fake.env,
        audioTransport: "sab-ring",
        capacityFrames: 4096,
      });
      await ctl.init();
      expect(ctl.getTransportMode()).toBe("message-port-chunks");
      expect(ctl.clockMode).toBe("raf-interpolated");
      expect(ctl.getSharedArrayBuffer()).toBeNull();
    } finally {
      setSab(originalSab);
    }
  });

  it("binds OS-negotiated sampleRate into SAB, processorOptions, and clock reader", async () => {
    for (const negotiatedRateHz of [44_100, 96_000]) {
      const fake = createFakeEnv({ negotiatedSampleRateHz: negotiatedRateHz });
      const ctl = new MainThreadAudioController({
        env: fake.env,
        audioTransport: "sab-ring",
        requestedSampleRateHz: 48_000,
        capacityFrames: 4096,
      });
      await ctl.init();
      expect(ctl.sampleRateHz).toBe(negotiatedRateHz);
      expect(fake.getLastSabConfig()?.sampleRateHz).toBe(negotiatedRateHz);
      expect(fake.getLastNodeOptions()?.processorOptions.sampleRateHz).toBe(negotiatedRateHz);
      expect(ctl.getClockSnapshot().sampleRateHz).toBe(negotiatedRateHz);
    }
  });

  it("clamps compensatedFrame to originFrame and manages full lifecycle", async () => {
    const fake = createFakeEnv({
      contextState: "suspended",
      baseLatency: 0.02,
      outputLatency: 0.03,
    });
    const ctl = new MainThreadAudioController({
      env: fake.env,
      audioTransport: "sab-ring",
      capacityFrames: 4096,
    });
    await ctl.init();
    const nextEpoch = ctl.seekToFrame(5_000);
    expect(nextEpoch).toBe(1);
    const sabCtrl = fake.getLastSabControl();
    expect(sabCtrl).not.toBeNull();
    if (sabCtrl) {
      sabCtrl.state.playheadFrame = 5_100;
    }
    // Latency is 50ms @ 48kHz = 2400 frames -> 5100 - 2400 < 5000, clamps to originFrame!
    expect(ctl.getClockSnapshot().compensatedFrame).toBe(5_000);
    await ctl.play();
    expect(fake.resume).toHaveBeenCalledTimes(1);
    expect(sabCtrl?.state.playbackState).toBe(PlaybackState.Playing);
    await ctl.pause();
    expect(fake.suspend).toHaveBeenCalledTimes(1);
    expect(sabCtrl?.state.playbackState).toBe(PlaybackState.Paused);
    ctl.setGain(0.5);
    ctl.setLimiterCeiling(0.8);
    expect(sabCtrl?.state.gainQ16).toBe(32_768);
    await ctl.stop();
    expect(sabCtrl?.state.playbackState).toBe(PlaybackState.Stopped);
    await ctl.dispose();
    expect(fake.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.close).toHaveBeenCalledTimes(1);
    await expect(ctl.play()).rejects.toThrow(/disposed/i);
  });
});

describe("computeCompensatedLatencyFrames", () => {
  it("falls back immediately when context is not running", () => {
    const ctx = makeContext({
      state: "suspended",
      baseLatency: 0.01,
      outputLatency: 0.04,
      getOutputTimestamp: () => ({ contextTime: 1.5, performanceTime: 1000 }),
    });
    expect(computeCompensatedLatencyFrames(ctx, 1000)).toBe(2_400);
  });

  it("uses exact getOutputTimestamp sign formula and rejects glitches", () => {
    const ctxAt = (currentTime: number, contextTime: number, performanceTime: number) =>
      makeContext({
        currentTime,
        getOutputTimestamp: () => ({ contextTime, performanceTime }),
      });
    // latencySec = 2.0 - (1.9 + (1000 - 950)/1000) = 0.05 s -> 2400 frames
    expect(computeCompensatedLatencyFrames(ctxAt(2.0, 1.9, 950), 1000)).toBe(2_400);
    // Zero, negative, and > 2.0s glitches -> fallback 0.03 s -> 1440 frames
    expect(computeCompensatedLatencyFrames(ctxAt(2.0, 0, 950), 1000)).toBe(1_440);
    expect(computeCompensatedLatencyFrames(ctxAt(1.8, 1.9, 950), 1000)).toBe(1_440);
    expect(computeCompensatedLatencyFrames(ctxAt(5.0, 1.9, 950), 1000)).toBe(1_440);
  });
});

describe("InterpolatedClockReader & MessagePortAudioProducer", () => {
  it("ignores stale ack epochs, freezes when paused, and caps extrapolation at 250 ms", () => {
    let now = 1000;
    const reader = new InterpolatedClockReader({ sampleRateHz: 48_000, nowMs: () => now });
    reader.setSeekTarget(2, 10_000);
    reader.setPlaybackState(PlaybackState.Playing);
    const ack = (epoch: number, playheadFrame: number, freeFrames: number, underrunCount = 0) => ({
      type: "clock-ack" as const,
      epoch,
      playheadFrame,
      freeFrames,
      underrunCount,
    });
    // Stale ack from epoch 1 must be ignored.
    expect(reader.handleWorkletMessage(ack(1, 2_000, 512, 3))).toBe(false);
    expect(reader.getClockSnapshot().rawPlayheadFrame).toBe(10_000);
    reader.handleWorkletMessage(ack(2, 12_000, 1024, 1));
    now = 1000 + MAX_INTERPOLATION_DRIFT_MS + 500;
    const cappedFrames = Math.round((MAX_INTERPOLATION_DRIFT_MS / 1000) * 48_000);
    expect(reader.getClockSnapshot().rawPlayheadFrame).toBe(12_000 + cappedFrames);
    reader.setPlaybackState(PlaybackState.Paused);
    now += 1000;
    expect(reader.getClockSnapshot().rawPlayheadFrame).toBe(12_000 + cappedFrames);
  });

  it("transfers fresh slices so T-015 reusable staging buffers remain attached", () => {
    const fake = createFakePort();
    const producer = new MessagePortAudioProducer(fake.port, 1, 4096);
    const stagingLeft = new Float32Array([0.1, 0.2, 0.3, 0.4]);
    const stagingRight = new Float32Array([0.5, 0.6, 0.7, 0.8]);
    const chunk: StereoPcmChunk = {
      left: stagingLeft,
      right: stagingRight,
      frameCount: 3,
      startFrame: 100,
      sampleRateHz: 48_000,
    };

    producer.sendPcmChunk(chunk);
    expect(stagingLeft.byteLength).toBe(16);
    expect(stagingRight.byteLength).toBe(16);
    const entry = fake.sent[0];
    expect(entry).toBeDefined();
    if (entry?.message.type === "pcm-chunk") {
      expect(entry.message.left.buffer).not.toBe(stagingLeft.buffer);
      expect(entry.message.right.buffer).not.toBe(stagingRight.buffer);
      expect(entry.message.left).toEqual(new Float32Array([0.1, 0.2, 0.3]));
      expect(entry.transfer).toEqual([entry.message.left.buffer, entry.message.right.buffer]);
    }

    const ack = (epoch: number, playheadFrame: number, freeFrames: number) => ({
      type: "clock-ack" as const,
      epoch,
      playheadFrame,
      freeFrames,
      underrunCount: 0,
    });
    // Backpressure ignores stale epoch acks.
    expect(producer.handleWorkletMessage(ack(0, 0, 12))).toBe(false);
    expect(producer.getFreeFrames()).toBe(4096);
    producer.handleWorkletMessage(ack(1, 3, 2048));
    expect(producer.getFreeFrames()).toBe(2048);
  });
});
