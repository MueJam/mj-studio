import { describe, expect, it, vi } from "vitest";
import {
  AudioSabControl,
  AudioSabRingConsumer,
  AudioSabRingProducer,
  attachAudioSabConsumer,
  attachAudioSabControl,
  attachAudioSabProducer,
  createAudioSabRing,
  readMasterClockSnapshot,
  readSeqlockPair,
  writeSeqlockPair,
} from "../../../src/audio/worklet/sab-ring";
import {
  CONTROL_BYTES,
  CONTROL_WORD_COUNT,
  DEFAULT_LIMITER_CEILING_LINEAR,
  DEFAULT_SAMPLE_RATE_HZ,
  framesToFlicks,
  linearToQ16,
  MAX_SEQLOCK_RETRIES,
  PlaybackState,
  Q16_ONE,
  SabControlWord,
  type StereoPcmChunk,
} from "../../../src/audio/worklet/types";

function makeChunk(
  frameCount: number,
  startFrame: number,
  sampleRateHz = DEFAULT_SAMPLE_RATE_HZ,
  leftFn: (i: number) => number = (i) => (i + 1) * 0.001,
  rightFn: (i: number) => number = (i) => -(i + 1) * 0.002,
): StereoPcmChunk {
  const left = new Float32Array(frameCount);
  const right = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i += 1) {
    left[i] = leftFn(i);
    right[i] = rightFn(i);
  }
  return { left, right, frameCount, startFrame, sampleRateHz };
}

function expectFloatPlanesEqual(actual: Float32Array, expected: Float32Array): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i += 1) {
    if (actual[i] !== expected[i]) {
      expect(actual[i], `mismatch at index ${i}`).toBe(expected[i]);
    }
  }
}

describe("sab-ring validation & initialization", () => {
  it("validates power-of-2 capacityFrames and positive integer sampleRateHz", () => {
    expect(() => createAudioSabRing({ capacityFrames: 0, sampleRateHz: 48_000 })).toThrow(
      RangeError,
    );
    expect(() => createAudioSabRing({ capacityFrames: 1000, sampleRateHz: 48_000 })).toThrow(
      RangeError,
    );
    expect(() => createAudioSabRing({ capacityFrames: -64, sampleRateHz: 48_000 })).toThrow(
      RangeError,
    );
    expect(() => createAudioSabRing({ capacityFrames: 1.5, sampleRateHz: 48_000 })).toThrow(
      RangeError,
    );
    expect(() => createAudioSabRing({ capacityFrames: 256, sampleRateHz: 0 })).toThrow(RangeError);
    expect(() => createAudioSabRing({ capacityFrames: 256, sampleRateHz: 48_000.5 })).toThrow(
      RangeError,
    );
  });

  it("allocates header + stereo planes and initializes default control words", () => {
    const config = { capacityFrames: 1024, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    expect(sab.byteLength).toBe(CONTROL_BYTES + 8 * config.capacityFrames);

    const ctrl = new Int32Array(sab, 0, CONTROL_WORD_COUNT);
    expect(Atomics.load(ctrl, SabControlWord.WRITE_INDEX)).toBe(0);
    expect(Atomics.load(ctrl, SabControlWord.PRODUCER_EPOCH)).toBe(0);
    expect(Atomics.load(ctrl, SabControlWord.EPOCH)).toBe(0);
    expect(Atomics.load(ctrl, SabControlWord.CONSUMER_EPOCH)).toBe(0);
    expect(Atomics.load(ctrl, SabControlWord.PLAYBACK_STATE)).toBe(PlaybackState.Stopped);
    expect(Atomics.load(ctrl, SabControlWord.GAIN_Q16)).toBe(Q16_ONE);
    expect(Atomics.load(ctrl, SabControlWord.CEILING_Q16)).toBe(
      linearToQ16(DEFAULT_LIMITER_CEILING_LINEAR),
    );
    expect(Atomics.load(ctrl, SabControlWord.ORIGIN_LO)).toBe(0);
    expect(Atomics.load(ctrl, SabControlWord.ORIGIN_HI)).toBe(0);
  });

  it("guards safely when SharedArrayBuffer is unavailable or buffer is invalid", () => {
    const config = { capacityFrames: 128, sampleRateHz: 48_000 };
    const smallSab = new SharedArrayBuffer(CONTROL_BYTES + 4 * config.capacityFrames);
    expect(() => attachAudioSabProducer(smallSab, config)).toThrow(RangeError);
    expect(() =>
      attachAudioSabControl(
        new ArrayBuffer(CONTROL_BYTES + 8 * 128) as unknown as SharedArrayBuffer,
        config,
      ),
    ).toThrow(TypeError);

    const sab = createAudioSabRing(config);
    const originalSab = globalThis.SharedArrayBuffer;
    try {
      vi.stubGlobal("SharedArrayBuffer", undefined);
      expect(() => createAudioSabRing(config)).toThrow(/SharedArrayBuffer/);
      expect(() => attachAudioSabConsumer(sab, config)).toThrow(/SharedArrayBuffer/);
    } finally {
      vi.stubGlobal("SharedArrayBuffer", originalSab);
    }
  });
});

describe("seqlock int53 & contention bounds", () => {
  it("splits and recombines non-negative int53 values above 2^32 with zero BigInt", () => {
    const sab = createAudioSabRing({ capacityFrames: 64, sampleRateHz: 48_000 });
    const ctrl = new Int32Array(sab, 0, CONTROL_WORD_COUNT);
    const cases = [
      0,
      1,
      0xffff_ffff,
      0x1_0000_0000,
      0x1_0000_0000 + 123_456_789,
      Number.MAX_SAFE_INTEGER,
    ];
    for (const expected of cases) {
      writeSeqlockPair(
        ctrl,
        SabControlWord.PLAYHEAD_LO,
        SabControlWord.PLAYHEAD_HI,
        SabControlWord.PLAYHEAD_SEQ,
        expected,
      );
      const actual = readSeqlockPair(
        ctrl,
        SabControlWord.PLAYHEAD_LO,
        SabControlWord.PLAYHEAD_HI,
        SabControlWord.PLAYHEAD_SEQ,
        -1,
      );
      expect(actual).toBe(expected);
      expect(Atomics.load(ctrl, SabControlWord.PLAYHEAD_SEQ) & 1).toBe(0);
    }
    expect(() =>
      writeSeqlockPair(
        ctrl,
        SabControlWord.ORIGIN_LO,
        SabControlWord.ORIGIN_HI,
        SabControlWord.ORIGIN_SEQ,
        -1,
      ),
    ).toThrow(RangeError);
  });

  it("terminates within MAX_SEQLOCK_RETRIES and returns fallback on sustained contention", () => {
    const sab = createAudioSabRing({ capacityFrames: 64, sampleRateHz: 48_000 });
    const ctrl = new Int32Array(sab, 0, CONTROL_WORD_COUNT);
    Atomics.store(ctrl, SabControlWord.PLAYHEAD_SEQ, 1); // permanently odd (writer active)

    const loadSpy = vi.spyOn(Atomics, "load");
    const result = readSeqlockPair(
      ctrl,
      SabControlWord.PLAYHEAD_LO,
      SabControlWord.PLAYHEAD_HI,
      SabControlWord.PLAYHEAD_SEQ,
      42_000,
    );
    expect(result).toBe(42_000);
    expect(loadSpy).toHaveBeenCalledTimes(MAX_SEQLOCK_RETRIES);
    loadSpy.mockRestore();
  });
});

describe("SPSC planar ring wraparound & streaming", () => {
  it("handles u32 index wraparound near 0xFFFF_FF80 cleanly", () => {
    const config = { capacityFrames: 256, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    const ctrl = new Int32Array(sab, 0, CONTROL_WORD_COUNT);
    const nearWrap = 0xffff_ff80 | 0;
    Atomics.store(ctrl, SabControlWord.WRITE_INDEX, nearWrap);
    Atomics.store(ctrl, SabControlWord.READ_INDEX, nearWrap);

    const producer = new AudioSabRingProducer(sab, config);
    const consumer = new AudioSabRingConsumer(sab, config);
    expect(producer.getFreeFrames()).toBe(256);
    expect(consumer.getAvailableFrames()).toBe(0);

    const chunk = makeChunk(200, 0);
    expect(producer.writeChunk(chunk)).toBe(200);
    expect(producer.getFreeFrames()).toBe(56);
    expect(consumer.getAvailableFrames()).toBe(200);
    // WRITE_INDEX has wrapped past 0xFFFF_FFFF to 0x48 (72)
    expect(Atomics.load(ctrl, SabControlWord.WRITE_INDEX) >>> 0).toBe(72);

    const outL = new Float32Array(200);
    const outR = new Float32Array(200);
    expect(consumer.readIntoStereo(outL, outR, 0, 200)).toBe(200);
    expect(outL).toEqual(chunk.left);
    expect(outR).toEqual(chunk.right);
    expect(producer.getFreeFrames()).toBe(256);
  });

  it("streams 144,000-frame (3s) T-015 chunks via partial writes across ring wraps", () => {
    const config = { capacityFrames: 16_384, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    const producer = attachAudioSabProducer(sab, config);
    const consumer = attachAudioSabConsumer(sab, config);

    const totalFrames = 144_000;
    const chunk = makeChunk(
      totalFrames,
      0,
      48_000,
      (i) => Math.sin(i * 0.01),
      (i) => Math.cos(i * 0.01),
    );
    const outL = new Float32Array(totalFrames);
    const outR = new Float32Array(totalFrames);

    let writeOffset = 0;
    let readOffset = 0;
    let partialCount = 0;
    while (readOffset < totalFrames) {
      if (writeOffset < totalFrames) {
        const written = producer.writeChunk(chunk, writeOffset);
        if (written > 0 && written < totalFrames - writeOffset) partialCount += 1;
        writeOffset += written;
      }
      readOffset += consumer.readIntoStereo(outL, outR, readOffset, 4096);
    }

    expect(partialCount).toBeGreaterThan(0);
    expectFloatPlanesEqual(outL, chunk.left);
    expectFloatPlanesEqual(outR, chunk.right);
  });

  it("preserves exact planar wrap copy when a write straddles the end of the ring", () => {
    const config = { capacityFrames: 128, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    const producer = attachAudioSabProducer(sab, config);
    const consumer = attachAudioSabConsumer(sab, config);

    const warmup = makeChunk(100, 0);
    expect(producer.writeChunk(warmup)).toBe(100);
    const tmpL = new Float32Array(100);
    expect(consumer.readIntoStereo(tmpL, null, 0, 100)).toBe(100);

    // Slot is now 100; writing 80 frames wraps 28 at [100..128) and 52 at [0..52)
    const wrapped = makeChunk(
      80,
      100,
      48_000,
      (i) => i + 10,
      (i) => -(i + 10),
    );
    expect(producer.writeChunk(wrapped)).toBe(80);
    const outL = new Float32Array(80);
    const outR = new Float32Array(80);
    expect(consumer.readIntoStereo(outL, outR, 0, 80)).toBe(80);
    expect(outL).toEqual(wrapped.left);
    expect(outR).toEqual(wrapped.right);
  });
});

describe("seek epoch handshake & cross-thread clock consistency", () => {
  it("prevents full-buffer seek deadlock and never flashes pre-seek playhead", () => {
    const config = { capacityFrames: 256, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    const producer = attachAudioSabProducer(sab, config);
    const consumer = attachAudioSabConsumer(sab, config);
    const control = new AudioSabControl(sab, config);

    // Fill ring completely (freeFrames === 0) and advance pre-seek playhead
    expect(producer.writeChunk(makeChunk(256, 0))).toBe(256);
    expect(producer.getFreeFrames()).toBe(0);
    consumer.publishPlayheadFrame(90_000);
    control.setLatencyFrames(1024);

    // Main thread initiates seek to 12_000
    const nextEpoch = control.setOriginAndBumpEpoch(12_000);
    expect(nextEpoch).toBe(1);

    const unsyncedSnap = control.readClockSnapshot();
    expect(unsyncedSnap.synced).toBe(false);
    expect(unsyncedSnap.epoch).toBe(1);
    expect(unsyncedSnap.compensatedFrame).toBe(12_000);
    expect(unsyncedSnap.rawPlayheadFrame).toBe(12_000);

    // Producer publishes PRODUCER_EPOCH even while freeFrames === 0
    const epochWriteStart = producer.beginSeekEpoch(nextEpoch);
    expect(producer.getProducerEpoch()).toBe(nextEpoch);
    expect(producer.getFreeFrames()).toBe(0);

    // Consumer snaps READ_INDEX = epochWriteStart -> frees 100% ring capacity
    consumer.snapReadIndex(epochWriteStart);
    expect(producer.getFreeFrames()).toBe(256);

    // Consumer resets playhead & publishes consumer epoch
    consumer.publishPlayheadFrame(12_000);
    consumer.publishConsumerEpoch(nextEpoch);

    const syncedAtOrigin = control.readClockSnapshot();
    expect(syncedAtOrigin.synced).toBe(true);
    expect(syncedAtOrigin.compensatedFrame).toBe(12_000); // clamped above origin despite latency

    // Advance playhead beyond latency
    consumer.publishPlayheadFrame(14_024);
    const syncedAdvanced = control.readClockSnapshot();
    expect(syncedAdvanced.synced).toBe(true);
    expect(syncedAdvanced.compensatedFrame).toBe(13_000);
    expect(syncedAdvanced.compensatedFlicks).toBe(framesToFlicks(13_000, 48_000));
  });

  it("handles rapid double-seek without flashing stale epoch playheads", () => {
    const config = { capacityFrames: 128, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    const consumer = attachAudioSabConsumer(sab, config);
    const control = attachAudioSabControl(sab, config);

    consumer.publishPlayheadFrame(50_000);
    const epoch1 = control.setOriginAndBumpEpoch(10_000);
    const epoch2 = control.setOriginAndBumpEpoch(80_000);
    expect(epoch1).toBe(1);
    expect(epoch2).toBe(2);

    // Stale consumer completes epoch 1 late
    consumer.publishPlayheadFrame(10_000);
    consumer.publishConsumerEpoch(epoch1);

    const midSnap = control.readClockSnapshot();
    expect(midSnap.synced).toBe(false);
    expect(midSnap.epoch).toBe(2);
    expect(midSnap.compensatedFrame).toBe(80_000);
    expect(midSnap.rawPlayheadFrame).toBe(80_000);
  });

  it("retries readMasterClockSnapshot when EPOCH changes mid-read", () => {
    const config = { capacityFrames: 128, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    const ctrl = new Int32Array(sab, 0, CONTROL_WORD_COUNT);
    const control = attachAudioSabControl(sab, config);
    const consumer = attachAudioSabConsumer(sab, config);

    consumer.publishPlayheadFrame(500);
    const originalLoad = Atomics.load;
    let injected = false;
    const spy = vi.spyOn(Atomics, "load").mockImplementation(((
      typed: Int32Array,
      index: number,
    ) => {
      if (!injected && index === SabControlWord.PLAYHEAD_LO) {
        injected = true;
        // Simulate cross-thread seek completing mid-read
        writeSeqlockPair(
          ctrl,
          SabControlWord.ORIGIN_LO,
          SabControlWord.ORIGIN_HI,
          SabControlWord.ORIGIN_SEQ,
          25_000,
        );
        Atomics.store(ctrl, SabControlWord.EPOCH, 1);
      }
      return originalLoad(typed, index);
    }) as typeof Atomics.load);

    const snap = control.readClockSnapshot();
    spy.mockRestore();
    expect(injected).toBe(true);
    expect(snap.epoch).toBe(1);
    expect(snap.synced).toBe(false);
    expect(snap.originFrame).toBe(25_000);
    expect(snap.compensatedFrame).toBe(25_000);
  });

  it("returns unsynced fallback snapshot when EPOCH churns past MAX_SEQLOCK_RETRIES", () => {
    const config = { capacityFrames: 128, sampleRateHz: 48_000 };
    const sab = createAudioSabRing(config);
    const ctrl = new Int32Array(sab, 0, CONTROL_WORD_COUNT);
    const originalLoad = Atomics.load;
    let fakeEpoch = 0;
    const spy = vi.spyOn(Atomics, "load").mockImplementation(((
      typed: Int32Array,
      index: number,
    ) => {
      if (index === SabControlWord.EPOCH) {
        fakeEpoch += 1;
        return fakeEpoch;
      }
      return originalLoad(typed, index);
    }) as typeof Atomics.load);

    const snap = readMasterClockSnapshot(ctrl, 48_000, 777, 888);
    spy.mockRestore();
    expect(snap.synced).toBe(false);
    expect(snap.originFrame).toBe(777);
    expect(snap.compensatedFrame).toBe(777);
  });
});

describe("framesToFlicks conversion", () => {
  it("computes exact flicks at 48 kHz, 44.1 kHz, and 96 kHz", () => {
    expect(framesToFlicks(48_000, 48_000)).toBe(705_600_000);
    expect(framesToFlicks(1, 48_000)).toBe(14_700);
    expect(framesToFlicks(44_100, 44_100)).toBe(705_600_000);
    expect(framesToFlicks(1, 44_100)).toBe(16_000);
    expect(framesToFlicks(96_000, 96_000)).toBe(705_600_000);
    expect(framesToFlicks(1, 96_000)).toBe(7_350);
    expect(framesToFlicks(0, 48_000)).toBe(0);
    expect(framesToFlicks(3, 47_999)).toBe(44_101); // non-divisor BigInt rounded path
  });

  it("throws RangeError on int53 overflow or invalid inputs", () => {
    expect(() => framesToFlicks(Math.ceil(Number.MAX_SAFE_INTEGER / 14_700) + 1, 48_000)).toThrow(
      RangeError,
    );
    expect(() => framesToFlicks(Math.ceil(Number.MAX_SAFE_INTEGER / 7_350) + 1, 47_999)).toThrow(
      RangeError,
    );
    expect(() => framesToFlicks(-1, 48_000)).toThrow(RangeError);
    expect(() => framesToFlicks(1.5, 48_000)).toThrow(RangeError);
    expect(() => framesToFlicks(1, 0)).toThrow(RangeError);
  });
});
