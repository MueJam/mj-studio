import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_AUDIO_QUANTUM_FRAMES,
  DEFAULT_LIMITER_CEILING_LINEAR,
  DEFAULT_SAMPLE_RATE_HZ,
  type IAudioSabConsumerPort,
  type IMessagePortLike,
  linearToQ16,
  type MainToWorkletMessage,
  PlaybackState,
  TRANSITION_FADE_FRAMES,
  type WorkletToMainMessage,
} from "../../../src/audio/worklet/types";
import { MuejamAudioProcessorCore } from "../../../src/audio/worklet/worklet-processor-core";

const TEST_CAPACITY_FRAMES = 4096;

interface FakeSabConsumer extends IAudioSabConsumerPort {
  targetEpoch: number;
  producerEpoch: number;
  epochWriteStart: number;
  playbackState: PlaybackState;
  gainLinear: number;
  ceilingLinear: number;
  originFrame: number;
  readIndex: number;
  playheadFrame: number;
  underrunCount: number;
  consumerEpoch: number;
  availableFrames: number;
  fillValueLeft: number;
  fillValueRight: number;
  onGetTargetEpoch?: () => number;
  pushFrames(count: number, leftValue?: number, rightValue?: number): void;
  snapReadIndexCalls: number[];
  publishConsumerEpochCalls: number[];
  publishPlayheadCalls: number[];
}

function createFakeSabConsumer(
  capacityFrames: number = TEST_CAPACITY_FRAMES,
  sampleRateHz: number = DEFAULT_SAMPLE_RATE_HZ,
): FakeSabConsumer {
  const consumer: FakeSabConsumer = {
    capacityFrames,
    sampleRateHz,
    targetEpoch: 0,
    producerEpoch: 0,
    epochWriteStart: 0,
    playbackState: PlaybackState.Playing,
    gainLinear: 1,
    ceilingLinear: DEFAULT_LIMITER_CEILING_LINEAR,
    originFrame: 0,
    readIndex: 0,
    playheadFrame: 0,
    underrunCount: 0,
    consumerEpoch: 0,
    availableFrames: 0,
    fillValueLeft: 0.25,
    fillValueRight: -0.25,
    snapReadIndexCalls: [],
    publishConsumerEpochCalls: [],
    publishPlayheadCalls: [],
    pushFrames(count: number, leftValue = 0.25, rightValue = -0.25): void {
      this.availableFrames += count;
      this.fillValueLeft = leftValue;
      this.fillValueRight = rightValue;
    },
    getTargetEpoch: () =>
      consumer.onGetTargetEpoch ? consumer.onGetTargetEpoch() : consumer.targetEpoch,
    getProducerEpoch: () => consumer.producerEpoch,
    getEpochWriteStart: () => consumer.epochWriteStart,
    getPlaybackState: () => consumer.playbackState,
    getGainLinear: () => consumer.gainLinear,
    getCeilingLinear: () => consumer.ceilingLinear,
    readOriginFrame: () => consumer.originFrame,
    getAvailableFrames: () => consumer.availableFrames,
    readIntoStereo(
      outLeft: Float32Array,
      outRight: Float32Array | null,
      outOffset: number,
      maxFrames: number,
    ): number {
      const toRead = Math.min(maxFrames, this.availableFrames);
      for (let i = 0; i < toRead; i++) {
        outLeft[outOffset + i] = this.fillValueLeft;
        if (outRight !== null) {
          outRight[outOffset + i] = this.fillValueRight;
        }
      }
      this.availableFrames -= toRead;
      this.readIndex = (this.readIndex + toRead) >>> 0;
      return toRead;
    },
    snapReadIndex(newReadIndex: number): void {
      this.readIndex = newReadIndex >>> 0;
      this.availableFrames = 0;
      this.snapReadIndexCalls.push(this.readIndex);
    },
    publishPlayheadFrame(frame: number): void {
      this.playheadFrame = frame;
      this.publishPlayheadCalls.push(frame);
    },
    incrementUnderrunCount: () => {
      consumer.underrunCount += 1;
    },
    publishConsumerEpoch(epoch: number): void {
      this.consumerEpoch = epoch;
      this.publishConsumerEpochCalls.push(epoch);
    },
  };
  return consumer;
}

function createMockPort(): {
  port: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage>;
  sent: WorkletToMainMessage[];
  postMessageSpy: ReturnType<typeof vi.fn>;
  dispatch(message: MainToWorkletMessage): void;
} {
  const sent: WorkletToMainMessage[] = [];
  const postMessageSpy = vi.fn((message: WorkletToMainMessage) => {
    sent.push(message);
  });
  const port: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage> = {
    onmessage: null,
    postMessage: postMessageSpy,
  };
  return {
    port,
    sent,
    postMessageSpy,
    dispatch(message: MainToWorkletMessage): void {
      port.onmessage?.({ data: message });
    },
  };
}

function createStereoOutput(frames: number = DEFAULT_AUDIO_QUANTUM_FRAMES): {
  left: Float32Array;
  right: Float32Array;
  outputs: Float32Array[][];
} {
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  return { left, right, outputs: [[left, right]] };
}

describe("worklet-processor-core", () => {
  it("runs 10,000 sab-ring quanta (~26.7 s) with 0 postMessage calls, exact playhead, and 0 underruns", () => {
    const consumer = createFakeSabConsumer();
    const { port, postMessageSpy } = createMockPort();
    const core = new MuejamAudioProcessorCore({
      mode: "sab-ring",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames: TEST_CAPACITY_FRAMES,
      consumer,
      port,
    });
    const { left, right, outputs } = createStereoOutput(DEFAULT_AUDIO_QUANTUM_FRAMES);
    const totalQuanta = 10_000;

    for (let q = 0; q < totalQuanta; q++) {
      consumer.pushFrames(DEFAULT_AUDIO_QUANTUM_FRAMES, 0.2, -0.2);
      const keepAlive = core.process(outputs);
      expect(keepAlive).toBe(true);
    }

    expect(postMessageSpy).not.toHaveBeenCalled();
    expect(consumer.playheadFrame).toBe(totalQuanta * DEFAULT_AUDIO_QUANTUM_FRAMES);
    expect(consumer.underrunCount).toBe(0);
    expect(left[0]).toBeCloseTo(0.2, 6);
    expect(right[0]).toBeCloseTo(-0.2, 6);
  });

  it("allocates zero internal fallback Float32Array buffers in sab-ring mode", () => {
    const consumer = createFakeSabConsumer();
    const sabCore = new MuejamAudioProcessorCore({
      mode: "sab-ring",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames: 262_144,
      consumer,
    });
    expect(sabCore.fallbackBufferBytes).toBe(0);
    for (const value of Object.values(sabCore)) {
      expect(value instanceof Float32Array).toBe(false);
    }

    const fbCore = new MuejamAudioProcessorCore({
      mode: "message-port-chunks",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames: 1024,
    });
    expect(fbCore.fallbackBufferBytes).toBe(1024 * 4 * 2);
  });

  it("holds playhead strictly at framesConsumed on underrun with 16-sample fade and counts underruns only after rendering", () => {
    const consumer = createFakeSabConsumer();
    const core = new MuejamAudioProcessorCore({
      mode: "sab-ring",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames: TEST_CAPACITY_FRAMES,
      consumer,
    });
    const { left, right, outputs } = createStereoOutput(DEFAULT_AUDIO_QUANTUM_FRAMES);

    // Before rendering anything in epoch 0, empty buffer must NOT increment underrunCount.
    core.process(outputs);
    expect(consumer.playheadFrame).toBe(0);
    expect(consumer.underrunCount).toBe(0);

    // Partial render: 40 frames available, then underrun for remaining 88 frames.
    consumer.pushFrames(40, 0.5, -0.5);
    core.process(outputs);
    expect(consumer.playheadFrame).toBe(40);
    expect(consumer.underrunCount).toBe(1);
    expect(left[39]).toBeCloseTo(0.5, 6);
    expect(right[39]).toBeCloseTo(-0.5, 6);
    // Verify 16-sample linear fade-out from 0.5 down to 0.
    expect(left[40]).toBeCloseTo((0.5 * (TRANSITION_FADE_FRAMES - 1)) / TRANSITION_FADE_FRAMES, 6);
    expect(right[40]).toBeCloseTo(
      (-0.5 * (TRANSITION_FADE_FRAMES - 1)) / TRANSITION_FADE_FRAMES,
      6,
    );
    expect(left[40 + TRANSITION_FADE_FRAMES - 1]).toBe(0);
    expect(left[DEFAULT_AUDIO_QUANTUM_FRAMES - 1]).toBe(0);

    // Full underrun: playhead MUST stay at 40 (zero drift), underrunCount increments.
    core.process(outputs);
    expect(consumer.playheadFrame).toBe(40);
    expect(consumer.underrunCount).toBe(2);
    expect(left[0]).toBe(0);
  });

  it("applies click-free 16-sample fade-out on pause/stop transitions and stays silent", () => {
    const consumer = createFakeSabConsumer();
    const core = new MuejamAudioProcessorCore({
      mode: "sab-ring",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames: TEST_CAPACITY_FRAMES,
      consumer,
    });
    const { left, right, outputs } = createStereoOutput(DEFAULT_AUDIO_QUANTUM_FRAMES);

    consumer.pushFrames(DEFAULT_AUDIO_QUANTUM_FRAMES, 0.6, -0.4);
    core.process(outputs);
    expect(consumer.playheadFrame).toBe(DEFAULT_AUDIO_QUANTUM_FRAMES);

    // Pause mid-playback -> smooth 16-sample fade to 0, no underrun, playhead frozen.
    consumer.playbackState = PlaybackState.Paused;
    core.process(outputs);
    expect(left[0]).toBeCloseTo((0.6 * (TRANSITION_FADE_FRAMES - 1)) / TRANSITION_FADE_FRAMES, 6);
    expect(right[0]).toBeCloseTo((-0.4 * (TRANSITION_FADE_FRAMES - 1)) / TRANSITION_FADE_FRAMES, 6);
    expect(left[TRANSITION_FADE_FRAMES - 1]).toBe(0);
    expect(left[TRANSITION_FADE_FRAMES]).toBe(0);
    expect(consumer.playheadFrame).toBe(DEFAULT_AUDIO_QUANTUM_FRAMES);
    expect(consumer.underrunCount).toBe(0);

    // Stop while already silent -> stays strictly silent.
    consumer.playbackState = PlaybackState.Stopped;
    core.process(outputs);
    expect(left.every((sample) => sample === 0)).toBe(true);
    expect(consumer.underrunCount).toBe(0);
  });

  it("performs sab seek/epoch handshake, suppresses post-seek EOF underruns, and guards double-seek races", () => {
    const consumer = createFakeSabConsumer();
    const core = new MuejamAudioProcessorCore({
      mode: "sab-ring",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames: TEST_CAPACITY_FRAMES,
      consumer,
    });
    const { left, outputs } = createStereoOutput(DEFAULT_AUDIO_QUANTUM_FRAMES);

    // Play 1 quantum so lastSample is non-zero and hasRenderedInEpoch is true.
    consumer.pushFrames(DEFAULT_AUDIO_QUANTUM_FRAMES, 0.4, -0.4);
    core.process(outputs);

    // Step 1: Main thread bumps targetEpoch = 1, producer hasn't caught up yet.
    consumer.targetEpoch = 1;
    consumer.originFrame = 50_000;
    consumer.epochWriteStart = 777;
    core.process(outputs);
    expect(consumer.consumerEpoch).toBe(0);
    expect(consumer.underrunCount).toBe(0);
    expect(left[0]).toBeCloseTo((0.4 * (TRANSITION_FADE_FRAMES - 1)) / TRANSITION_FADE_FRAMES, 6);
    expect(left[TRANSITION_FADE_FRAMES - 1]).toBe(0);

    // Step 2: Simultaneous double-seek race right before publishConsumerEpoch(1).
    let targetEpochReads = 0;
    consumer.producerEpoch = 1;
    consumer.onGetTargetEpoch = () => {
      targetEpochReads += 1;
      // First read returns 1 (enters handshake); re-check read sees 2 (raced double-seek!).
      return targetEpochReads === 1 ? 1 : 2;
    };
    core.process(outputs);
    expect(consumer.publishConsumerEpochCalls).toEqual([]);
    expect(consumer.consumerEpoch).toBe(0);
    expect(consumer.underrunCount).toBe(0);

    // Step 3: Settle on epoch 2 (EOF 0-frame seek flush).
    consumer.onGetTargetEpoch = undefined;
    consumer.targetEpoch = 2;
    consumer.producerEpoch = 2;
    consumer.originFrame = 99_000;
    consumer.epochWriteStart = 1024;
    core.process(outputs);
    expect(consumer.snapReadIndexCalls).toContain(1024);
    expect(consumer.playheadFrame).toBe(99_000);
    expect(consumer.consumerEpoch).toBe(2);
    expect(consumer.underrunCount).toBe(0);

    // Subsequent 0-frame EOF quanta MUST NOT increment underrunCount.
    core.process(outputs);
    core.process(outputs);
    expect(consumer.playheadFrame).toBe(99_000);
    expect(consumer.underrunCount).toBe(0);
    expect(left.every((sample) => sample === 0)).toBe(true);
  });

  it("handles empty outputs, mono outputs, and variable render quantum lengths (64/128/256)", () => {
    const consumer = createFakeSabConsumer();
    const core = new MuejamAudioProcessorCore({
      mode: "sab-ring",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames: TEST_CAPACITY_FRAMES,
      consumer,
    });

    // Empty output bus / empty channel / 0-length buffer.
    expect(core.process([])).toBe(true);
    expect(core.process([[]])).toBe(true);
    expect(core.process([[new Float32Array(0)]])).toBe(true);
    expect(consumer.playheadFrame).toBe(0);

    // Mono output with variable quanta: 64, 128, 256.
    const quanta = [64, 128, 256];
    let expectedPlayhead = 0;
    for (const qLen of quanta) {
      const mono = new Float32Array(qLen);
      consumer.pushFrames(qLen, 0.3, -0.3);
      expect(core.process([[mono]])).toBe(true);
      expectedPlayhead += qLen;
      expect(mono[0]).toBeCloseTo(0.3, 6);
      expect(mono[qLen - 1]).toBeCloseTo(0.3, 6);
      expect(consumer.playheadFrame).toBe(expectedPlayhead);
    }
  });

  it("supports message-port-chunks fallback with stale epoch drop, seek flush, mono downmix, and throttled clock-ack", () => {
    const { port, sent, dispatch } = createMockPort();
    const capacityFrames = 1024;
    const ackIntervalMs = 10; // 480 frames @ 48 kHz
    const core = new MuejamAudioProcessorCore({
      mode: "message-port-chunks",
      sampleRateHz: DEFAULT_SAMPLE_RATE_HZ,
      capacityFrames,
      port,
      ackIntervalMs,
    });

    // Seek to epoch 2, origin 1000.
    dispatch({ type: "seek", epoch: 2, originFrame: 1000 });
    dispatch({ type: "playback-state", state: PlaybackState.Playing });
    dispatch({
      type: "gain",
      gainQ16: linearToQ16(0.5),
      ceilingQ16: linearToQ16(DEFAULT_LIMITER_CEILING_LINEAR),
    });

    // Stale chunk from epoch 1 MUST be dropped.
    dispatch({
      type: "pcm-chunk",
      epoch: 1,
      startFrame: 0,
      frameCount: 256,
      left: new Float32Array(256).fill(0.9),
      right: new Float32Array(256).fill(0.9),
    });

    // Fresh chunk for epoch 2 (512 frames).
    dispatch({
      type: "pcm-chunk",
      epoch: 2,
      startFrame: 1000,
      frameCount: 512,
      left: new Float32Array(512).fill(0.8),
      right: new Float32Array(512).fill(0.4),
    });

    // Render 4 x 128 = 512 frames -> crosses 480-frame ack threshold once.
    const { left, right, outputs } = createStereoOutput(128);
    core.process(outputs);
    expect(left[0]).toBeCloseTo(0.4, 4); // 0.8 * 0.5 gain
    expect(right[0]).toBeCloseTo(0.2, 4); // 0.4 * 0.5 gain
    expect(sent.length).toBe(0);

    core.process(outputs);
    core.process(outputs);
    expect(sent.length).toBe(0); // 384 frames < 480

    core.process(outputs); // 512 frames >= 480 -> throttled ack emitted!
    expect(sent.length).toBe(1);
    expect(sent[0]).toEqual({
      type: "clock-ack",
      epoch: 2,
      playheadFrame: 1512,
      freeFrames: capacityFrames,
      underrunCount: 0,
    });

    // Higher epoch chunk resets buffer cleanly and replaces epoch 2.
    dispatch({
      type: "pcm-chunk",
      epoch: 3,
      startFrame: 5000,
      frameCount: 128,
      left: new Float32Array(128).fill(0.6),
      right: new Float32Array(128).fill(0.2),
    });
    const mono = new Float32Array(128);
    core.process([[mono]]);
    // Mono downmix avg(0.6, 0.2) = 0.4, * 0.5 gain = 0.2.
    expect(mono[0]).toBeCloseTo(0.2, 4);
  });
});
