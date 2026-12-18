import { describe, expect, it, vi } from "vitest";
import {
  attachAudioSabConsumer,
  attachAudioSabControl,
  attachAudioSabProducer,
  ChunkAudioDecoder,
  createAudioSabRing,
  DEFAULT_SAMPLE_RATE_HZ,
  framesToFlicks,
  type IAudioContextPort,
  type IAudioWorkletHostEnv,
  type IAudioWorkletNodePort,
  type IMessagePortLike,
  MainThreadAudioController,
  type MainToWorkletMessage,
  MUEJAM_AUDIO_WORKLET_NAME,
  MuejamAudioProcessorCore,
  RollingChunkAudioMixer,
  registerMuejamAudioWorklet,
  SoftKneeDucker,
  type WorkletProcessorOptions,
  type WorkletToMainMessage,
} from "../../../src";

function createFakePortPair(): {
  readonly mainPort: IMessagePortLike<WorkletToMainMessage, MainToWorkletMessage>;
  readonly workletPort: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage>;
  readonly mainSentCount: () => number;
  readonly workletSentCount: () => number;
} {
  let mainSent = 0;
  let workletSent = 0;
  const mainPort: IMessagePortLike<WorkletToMainMessage, MainToWorkletMessage> = {
    onmessage: null,
    postMessage(message) {
      mainSent += 1;
      workletPort.onmessage?.({ data: message });
    },
  };
  const workletPort: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage> = {
    onmessage: null,
    postMessage(message) {
      workletSent += 1;
      mainPort.onmessage?.({ data: message });
    },
  };
  return {
    mainPort,
    workletPort,
    mainSentCount: () => mainSent,
    workletSentCount: () => workletSent,
  };
}

function createHostEnv(
  negotiatedSampleRateHz: number,
  ports: ReturnType<typeof createFakePortPair>,
  onProcessorOptions: (opts: WorkletProcessorOptions) => void,
): {
  readonly env: IAudioWorkletHostEnv;
  readonly setState: (s: IAudioContextPort["state"]) => void;
} {
  let state: IAudioContextPort["state"] = "suspended";
  const ctx: IAudioContextPort = {
    get state() {
      return state;
    },
    sampleRate: negotiatedSampleRateHz,
    currentTime: 10,
    baseLatency: 0.01,
    outputLatency: 0.02,
    destination: {},
    async resume() {
      state = "running";
    },
    async suspend() {
      state = "suspended";
    },
    async close() {
      state = "closed";
    },
  };
  const node: IAudioWorkletNodePort = {
    port: ports.mainPort,
    connect() {
      // No-op in unit test.
    },
    disconnect() {
      // No-op in unit test.
    },
  };
  return {
    env: {
      isMainThread: true,
      nowMs: () => 1000,
      createAudioContext: () => ctx,
      createWorkletNode(_c, _n, options) {
        onProcessorOptions(options.processorOptions);
        return node;
      },
      createSab: createAudioSabRing,
      attachSabControl: attachAudioSabControl,
    },
    setState(next) {
      state = next;
    },
  };
}

describe("T-016 audio/worklet barrel integration", () => {
  it("streams T-015 RollingChunkAudioMixer output through SAB -> Worklet -> MainThreadAudioController", async () => {
    const fs = DEFAULT_SAMPLE_RATE_HZ;
    const capacityFrames = 4096;
    const ports = createFakePortPair();
    let capturedOpts: WorkletProcessorOptions | null = null;
    const { env } = createHostEnv(fs, ports, (opts) => {
      capturedOpts = opts;
    });

    const controller = new MainThreadAudioController({
      env,
      audioTransport: "sab-ring",
      requestedSampleRateHz: fs,
      capacityFrames,
    });
    await controller.init();
    const sab = controller.getSharedArrayBuffer();
    if (!sab || !capturedOpts) throw new Error("Expected SAB and processorOptions.");

    const producer = attachAudioSabProducer(sab, { sampleRateHz: fs, capacityFrames });
    const consumer = attachAudioSabConsumer(sab, { sampleRateHz: fs, capacityFrames });
    const core = new MuejamAudioProcessorCore({
      mode: "sab-ring",
      sampleRateHz: fs,
      capacityFrames,
      consumer,
      port: ports.workletPort,
    });
    expect(core.fallbackBufferBytes).toBe(0);

    // Produce a real T-015 chunk of constant 0.25 stereo audio.
    const blob = new Blob(["tone"]);
    const decoder = new ChunkAudioDecoder({
      async openTrackSink() {
        return {
          sink: {
            async *samples() {
              yield {
                format: "f32-planar",
                sampleRate: fs,
                numberOfFrames: 512,
                numberOfChannels: 2,
                timestampSec: 0,
                durationSec: 512 / fs,
                copyTo(dest) {
                  dest.fill(0.25);
                },
                close() {
                  // Closed by ChunkAudioDecoder.
                },
              };
            },
          },
          dispose: () => undefined,
        };
      },
    });
    const mixer = new RollingChunkAudioMixer({
      decoder,
      ducker: new SoftKneeDucker({ thresholdDb: -20, ratio: 4, kneeWidthDb: 6 }),
      sampleRateHz: fs,
      chunkDurationSec: 2,
    });

    const chunk = await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: 512,
      stems: [
        {
          stemId: "tone-1",
          role: "other",
          source: blob,
          timelineStartFrame: 0,
          sourceStartFrame: 0,
          frameCount: 512,
        },
      ],
      duckingEnabled: false,
    });

    expect(producer.writeChunk(chunk, 0)).toBe(512);
    await controller.play();

    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    for (let q = 0; q < 4; q += 1) {
      core.process([[outL, outR]]);
    }
    expect(outL[10]).toBeCloseTo(0.25, 5);
    expect(ports.workletSentCount()).toBe(0);

    const snap = controller.getClockSnapshot();
    expect(snap.synced).toBe(true);
    expect(snap.rawPlayheadFrame).toBe(512);
    expect(controller.getPlayheadFlicks()).toBe(framesToFlicks(snap.compensatedFrame, fs));

    // Underrun advances 0 frames (no permanent A/V lip-sync drift).
    core.process([[outL, outR]]);
    expect(controller.getClockSnapshot().rawPlayheadFrame).toBe(512);
    expect(controller.getClockSnapshot().underrunCount).toBe(1);

    // Seek bumps epoch; before CONSUMER_EPOCH catches up, clock returns originFrame immediately.
    const nextEpoch = controller.seekToFrame(24_000);
    expect(controller.getClockSnapshot().synced).toBe(false);
    expect(controller.getClockSnapshot().compensatedFrame).toBe(24_000);
    producer.beginSeekEpoch(nextEpoch);
    core.process([[outL, outR]]);
    expect(controller.getClockSnapshot().synced).toBe(true);
    expect(controller.getClockSnapshot().rawPlayheadFrame).toBe(24_000);

    // Mono output downmixes L/R (0.5 * (L + R)) cleanly in sab-ring mode.
    const monoBuf = new Float32Array(128);
    expect(
      producer.writeChunk({
        left: new Float32Array(128).fill(0.0),
        right: new Float32Array(128).fill(0.6),
        frameCount: 128,
        startFrame: 24_000,
        sampleRateHz: fs,
      }),
    ).toBe(128);
    core.process([[monoBuf]]);
    expect(monoBuf[0]).toBeCloseTo(0.3, 5);

    mixer.dispose();
    await controller.dispose();
  });

  it("keeps T-015 reusable staging buffers attached in message-port-chunks fallback", async () => {
    const fs = DEFAULT_SAMPLE_RATE_HZ;
    const ports = createFakePortPair();
    const { env } = createHostEnv(fs, ports, () => undefined);
    const controller = new MainThreadAudioController({
      env,
      audioTransport: "message-port-chunks",
      requestedSampleRateHz: fs,
      capacityFrames: 1024,
    });
    await controller.init();
    const core = new MuejamAudioProcessorCore({
      mode: "message-port-chunks",
      sampleRateHz: fs,
      capacityFrames: 1024,
      port: ports.workletPort,
      ackIntervalMs: 1,
    });
    const producer = controller.getMessagePortProducer();
    if (!producer) throw new Error("Expected fallback MessagePortAudioProducer.");

    const mixLeft = new Float32Array(256).fill(0.3);
    const mixRight = new Float32Array(256).fill(-0.3);
    producer.sendPcmChunk({
      left: mixLeft,
      right: mixRight,
      frameCount: 256,
      startFrame: 0,
      sampleRateHz: fs,
    });
    expect(mixLeft.byteLength).toBe(256 * 4);
    expect(mixRight.byteLength).toBe(256 * 4);

    await controller.play();
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    core.process([[outL, outR]]);
    expect(outL[0]).toBeCloseTo(0.3, 5);
    expect(ports.workletSentCount()).toBeGreaterThanOrEqual(1);
    await controller.dispose();
  });

  it("registers AudioWorkletProcessor cleanly and preserves pure bundle isolation", async () => {
    let registeredName = "";
    let RegisteredCtor:
      | (new (o?: {
          processorOptions?: WorkletProcessorOptions;
        }) => unknown)
      | null = null;
    class BaseProcessor {
      public readonly port: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage> = {
        onmessage: null,
        postMessage: () => undefined,
      };
      public process(): boolean {
        return true;
      }
    }
    expect(
      registerMuejamAudioWorklet({
        AudioWorkletProcessor: BaseProcessor,
        registerProcessor(name, ctor) {
          registeredName = name;
          RegisteredCtor = ctor;
        },
      }),
    ).toBe(true);
    expect(registeredName).toBe(MUEJAM_AUDIO_WORKLET_NAME);
    expect(RegisteredCtor).not.toBeNull();

    // Runtime isolation test: worklet-registration module graph must never pull in mediabunny.
    vi.resetModules();
    vi.doMock("mediabunny", () => {
      throw new Error("AudioWorklet bundle must never import mediabunny.");
    });
    const isolatedMod = await import("../../../src/audio/worklet/worklet-registration");
    expect(typeof isolatedMod.registerMuejamAudioWorklet).toBe("function");
    vi.doUnmock("mediabunny");
  });
});
