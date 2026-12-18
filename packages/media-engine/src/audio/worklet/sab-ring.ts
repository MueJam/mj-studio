import {
  type AudioRingConfig,
  type ClockSnapshot,
  CONTROL_BYTES,
  CONTROL_WORD_COUNT,
  DEFAULT_LIMITER_CEILING_LINEAR,
  framesToFlicks,
  hasSharedArrayBufferSupport,
  type IAudioSabConsumerPort,
  type IAudioSabControlPort,
  isPowerOfTwo,
  linearToQ16,
  MAX_SEQLOCK_RETRIES,
  PlaybackState,
  Q16_ONE,
  q16ToLinear,
  SabControlWord,
  type StereoPcmChunk,
  TWO_POW_32,
} from "./types";

const W = SabControlWord;

interface RingViews {
  readonly ctrl: Int32Array;
  readonly leftPlane: Float32Array;
  readonly rightPlane: Float32Array;
  readonly capacityFrames: number;
  readonly capacityMask: number;
  readonly sampleRateHz: number;
}

function validateRingConfig(config: AudioRingConfig): void {
  if (!isPowerOfTwo(config.capacityFrames)) {
    throw new RangeError(`capacityFrames must be a power of 2, got ${config.capacityFrames}.`);
  }
  if (!Number.isInteger(config.sampleRateHz) || config.sampleRateHz <= 0) {
    throw new RangeError(`sampleRateHz must be a positive integer, got ${config.sampleRateHz}.`);
  }
}

function createRingViews(sab: unknown, config: AudioRingConfig): RingViews {
  validateRingConfig(config);
  if (!hasSharedArrayBufferSupport()) {
    throw new Error("SharedArrayBuffer is unavailable in this execution environment.");
  }
  if (!(sab instanceof SharedArrayBuffer)) {
    throw new TypeError("Expected a SharedArrayBuffer instance for the audio ring.");
  }
  const minBytes = CONTROL_BYTES + 8 * config.capacityFrames;
  if (sab.byteLength < minBytes) {
    throw new RangeError(`SAB too small: expected >= ${minBytes} bytes, got ${sab.byteLength}.`);
  }
  const rightOffsetBytes = CONTROL_BYTES + 4 * config.capacityFrames;
  return {
    ctrl: new Int32Array(sab, 0, CONTROL_WORD_COUNT),
    leftPlane: new Float32Array(sab, CONTROL_BYTES, config.capacityFrames),
    rightPlane: new Float32Array(sab, rightOffsetBytes, config.capacityFrames),
    capacityFrames: config.capacityFrames,
    capacityMask: config.capacityFrames - 1,
    sampleRateHz: config.sampleRateHz,
  };
}

function loadU32(ctrl: Int32Array, word: SabControlWord): number {
  return Atomics.load(ctrl, word) >>> 0;
}

function storeI32(ctrl: Int32Array, word: SabControlWord, value: number): void {
  Atomics.store(ctrl, word, value | 0);
}

function clampI32NonNegative(value: number): number {
  return !Number.isFinite(value) || value <= 0 ? 0 : Math.min(Math.round(value), 0x7fff_ffff);
}

function readPlaybackState(ctrl: Int32Array): PlaybackState {
  const rawState = Atomics.load(ctrl, W.PLAYBACK_STATE);
  if (rawState === PlaybackState.Playing) return PlaybackState.Playing;
  return rawState === PlaybackState.Paused ? PlaybackState.Paused : PlaybackState.Stopped;
}

function writePlaneWrapped(
  dest: Float32Array,
  src: Float32Array,
  slot: number,
  srcOffset: number,
  firstFrames: number,
  secondFrames: number,
): void {
  const mid = srcOffset + firstFrames;
  dest.subarray(slot, slot + firstFrames).set(src.subarray(srcOffset, mid));
  if (secondFrames > 0) dest.subarray(0, secondFrames).set(src.subarray(mid, mid + secondFrames));
}

function buildSnapshot(
  ctrl: Int32Array,
  epoch: number,
  synced: boolean,
  origin: number,
  raw: number,
  rateHz: number,
): ClockSnapshot {
  const latencyFrames = Math.max(0, Atomics.load(ctrl, W.LATENCY_FRAMES));
  const compensatedFrame = synced ? Math.max(origin, raw - latencyFrames) : origin;
  return {
    rawPlayheadFrame: synced ? raw : origin,
    originFrame: origin,
    latencyFrames,
    compensatedFrame,
    compensatedFlicks: framesToFlicks(compensatedFrame, rateHz),
    epoch,
    synced,
    playbackState: readPlaybackState(ctrl),
    underrunCount: loadU32(ctrl, W.UNDERRUN_COUNT),
    sampleRateHz: rateHz,
  };
}

/** Write a non-negative `int53` frame value into a 3-word seqlock with zero `BigInt`. */
export function writeSeqlockPair(
  ctrl: Int32Array,
  loWord: SabControlWord,
  hiWord: SabControlWord,
  seqWord: SabControlWord,
  value: number,
): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`Seqlock value must be a non-negative safe integer, got ${value}.`);
  }
  const oddSeq = ((Atomics.load(ctrl, seqWord) & ~1) + 1) | 0;
  storeI32(ctrl, seqWord, oddSeq);
  storeI32(ctrl, loWord, value >>> 0);
  storeI32(ctrl, hiWord, Math.floor(value / TWO_POW_32));
  storeI32(ctrl, seqWord, oddSeq + 1);
}

/** Read a non-negative `int53` frame value from a 3-word seqlock with bounded retries. */
export function readSeqlockPair(
  ctrl: Int32Array,
  loWord: SabControlWord,
  hiWord: SabControlWord,
  seqWord: SabControlWord,
  fallbackValue: number,
): number {
  for (let attempt = 0; attempt < MAX_SEQLOCK_RETRIES; attempt += 1) {
    const seqBefore = Atomics.load(ctrl, seqWord);
    if ((seqBefore & 1) !== 0) continue;
    const loVal = loadU32(ctrl, loWord);
    const hiVal = loadU32(ctrl, hiWord);
    if (seqBefore === Atomics.load(ctrl, seqWord)) return hiVal * TWO_POW_32 + loVal;
  }
  return fallbackValue;
}

/** Read a cross-thread-consistent clock snapshot retrying if `EPOCH` changes mid-read. */
export function readMasterClockSnapshot(
  ctrl: Int32Array,
  sampleRateHz: number,
  fallbackOrigin = 0,
  fallbackPlayhead = 0,
): ClockSnapshot {
  for (let attempt = 0; attempt < MAX_SEQLOCK_RETRIES; attempt += 1) {
    const ep0 = loadU32(ctrl, W.EPOCH);
    const orig = readSeqlockPair(ctrl, W.ORIGIN_LO, W.ORIGIN_HI, W.ORIGIN_SEQ, fallbackOrigin);
    const cEp = loadU32(ctrl, W.CONSUMER_EPOCH);
    const raw = readSeqlockPair(
      ctrl,
      W.PLAYHEAD_LO,
      W.PLAYHEAD_HI,
      W.PLAYHEAD_SEQ,
      fallbackPlayhead,
    );
    const ep1 = loadU32(ctrl, W.EPOCH);
    if (ep0 === ep1) return buildSnapshot(ctrl, ep1, cEp === ep1, orig, raw, sampleRateHz);
  }
  return buildSnapshot(
    ctrl,
    loadU32(ctrl, W.EPOCH),
    false,
    fallbackOrigin,
    fallbackOrigin,
    sampleRateHz,
  );
}

/** Allocate and initialize a 128-byte-header planar stereo `SharedArrayBuffer` ring. */
export function createAudioSabRing(config: AudioRingConfig): SharedArrayBuffer {
  validateRingConfig(config);
  if (!hasSharedArrayBufferSupport()) {
    throw new Error("SharedArrayBuffer is unavailable in this execution environment.");
  }
  const sab = new SharedArrayBuffer(CONTROL_BYTES + 8 * config.capacityFrames);
  const ctrl = new Int32Array(sab, 0, CONTROL_WORD_COUNT);
  Atomics.store(ctrl, W.PLAYBACK_STATE, PlaybackState.Stopped);
  Atomics.store(ctrl, W.GAIN_Q16, Q16_ONE);
  Atomics.store(ctrl, W.CEILING_Q16, linearToQ16(DEFAULT_LIMITER_CEILING_LINEAR));
  return sab;
}

/** Producer side (Media Worker) — sole writer of CL0 words `0..2`. */
export class AudioSabRingProducer {
  private readonly views: RingViews;
  public readonly capacityFrames: number;
  public readonly sampleRateHz: number;

  public constructor(sab: SharedArrayBuffer, config: AudioRingConfig) {
    this.views = createRingViews(sab, config);
    this.capacityFrames = config.capacityFrames;
    this.sampleRateHz = config.sampleRateHz;
  }

  public getTargetEpoch(): number {
    return loadU32(this.views.ctrl, W.EPOCH);
  }

  public getProducerEpoch(): number {
    return loadU32(this.views.ctrl, W.PRODUCER_EPOCH);
  }

  public getFreeFrames(): number {
    const c = this.views.ctrl;
    const usedFrames = (loadU32(c, W.WRITE_INDEX) - loadU32(c, W.READ_INDEX)) >>> 0;
    return Math.max(0, this.capacityFrames - usedFrames);
  }

  public beginSeekEpoch(targetEpoch: number): number {
    const c = this.views.ctrl;
    const epochWriteStart = loadU32(c, W.WRITE_INDEX);
    storeI32(c, W.EPOCH_WRITE_START, epochWriteStart);
    storeI32(c, W.PRODUCER_EPOCH, targetEpoch);
    return epochWriteStart;
  }

  public writeChunk(chunk: StereoPcmChunk, offsetFrames = 0): number {
    if (!Number.isInteger(offsetFrames) || offsetFrames < 0) {
      throw new RangeError(`offsetFrames must be a non-negative integer, got ${offsetFrames}.`);
    }
    const maxChunk = Math.min(chunk.frameCount, chunk.left.length, chunk.right.length);
    const n = Math.min(maxChunk - offsetFrames, this.getFreeFrames());
    if (n <= 0) return 0;
    const { ctrl, leftPlane, rightPlane, capacityMask } = this.views;
    const writeIdx = loadU32(ctrl, W.WRITE_INDEX);
    const slot = writeIdx & capacityMask;
    const first = Math.min(n, this.capacityFrames - slot);
    const second = n - first;
    writePlaneWrapped(leftPlane, chunk.left, slot, offsetFrames, first, second);
    writePlaneWrapped(rightPlane, chunk.right, slot, offsetFrames, first, second);
    storeI32(ctrl, W.WRITE_INDEX, writeIdx + n);
    return n;
  }
}

/** Consumer side (`AudioWorklet`) — sole writer of isolated cache line CL1 words `16..21`. */
export class AudioSabRingConsumer implements IAudioSabConsumerPort {
  private readonly views: RingViews;
  private lastOriginFrame = 0;
  public readonly capacityFrames: number;
  public readonly sampleRateHz: number;

  public constructor(sab: SharedArrayBuffer, config: AudioRingConfig) {
    this.views = createRingViews(sab, config);
    this.capacityFrames = config.capacityFrames;
    this.sampleRateHz = config.sampleRateHz;
  }

  public getTargetEpoch(): number {
    return loadU32(this.views.ctrl, W.EPOCH);
  }
  public getProducerEpoch(): number {
    return loadU32(this.views.ctrl, W.PRODUCER_EPOCH);
  }
  public getEpochWriteStart(): number {
    return loadU32(this.views.ctrl, W.EPOCH_WRITE_START);
  }
  public getPlaybackState(): PlaybackState {
    return readPlaybackState(this.views.ctrl);
  }
  public getGainLinear(): number {
    return q16ToLinear(Atomics.load(this.views.ctrl, W.GAIN_Q16));
  }
  public getCeilingLinear(): number {
    return q16ToLinear(Atomics.load(this.views.ctrl, W.CEILING_Q16));
  }
  public snapReadIndex(newReadIndex: number): void {
    storeI32(this.views.ctrl, W.READ_INDEX, newReadIndex);
  }
  public publishConsumerEpoch(epoch: number): void {
    storeI32(this.views.ctrl, W.CONSUMER_EPOCH, epoch);
  }

  public readOriginFrame(): number {
    const c = this.views.ctrl;
    const orig = readSeqlockPair(c, W.ORIGIN_LO, W.ORIGIN_HI, W.ORIGIN_SEQ, this.lastOriginFrame);
    this.lastOriginFrame = orig;
    return orig;
  }

  public getAvailableFrames(): number {
    const c = this.views.ctrl;
    return Math.min(
      (loadU32(c, W.WRITE_INDEX) - loadU32(c, W.READ_INDEX)) >>> 0,
      this.capacityFrames,
    );
  }

  public readIntoStereo(
    outL: Float32Array,
    outR: Float32Array | null,
    off: number,
    max: number,
  ): number {
    const limit = outR === null ? outL.length : Math.min(outL.length, outR.length);
    const n = Math.min(Math.max(0, max), this.getAvailableFrames(), Math.max(0, limit - off));
    if (n === 0) return 0;
    const { ctrl, leftPlane, rightPlane, capacityMask } = this.views;
    const readIdx = loadU32(ctrl, W.READ_INDEX);
    for (let i = 0; i < n; i += 1) {
      const slot = (readIdx + i) & capacityMask;
      const sampleL = leftPlane[slot] ?? 0;
      if (outR === null) {
        outL[off + i] = 0.5 * (sampleL + (rightPlane[slot] ?? 0));
      } else {
        outL[off + i] = sampleL;
        outR[off + i] = rightPlane[slot] ?? 0;
      }
    }
    storeI32(ctrl, W.READ_INDEX, readIdx + n);
    return n;
  }

  public publishPlayheadFrame(playheadFrame: number): void {
    writeSeqlockPair(this.views.ctrl, W.PLAYHEAD_LO, W.PLAYHEAD_HI, W.PLAYHEAD_SEQ, playheadFrame);
  }

  public incrementUnderrunCount(): void {
    const c = this.views.ctrl;
    storeI32(c, W.UNDERRUN_COUNT, Atomics.load(c, W.UNDERRUN_COUNT) + 1);
  }
}

/** Main-Thread control side — sole writer of CL0 words `8..15`. */
export class AudioSabControl implements IAudioSabControlPort {
  private readonly ctrl: Int32Array;
  private lastOriginFrame = 0;
  private lastPlayheadFrame = 0;
  public readonly capacityFrames: number;
  public readonly sampleRateHz: number;

  public constructor(sab: SharedArrayBuffer, config: AudioRingConfig) {
    this.ctrl = createRingViews(sab, config).ctrl;
    this.capacityFrames = config.capacityFrames;
    this.sampleRateHz = config.sampleRateHz;
  }

  public getEpoch(): number {
    return loadU32(this.ctrl, W.EPOCH);
  }

  public setOriginAndBumpEpoch(originFrame: number): number {
    writeSeqlockPair(this.ctrl, W.ORIGIN_LO, W.ORIGIN_HI, W.ORIGIN_SEQ, originFrame);
    this.lastOriginFrame = originFrame;
    const nextEpoch = (this.getEpoch() + 1) >>> 0;
    storeI32(this.ctrl, W.EPOCH, nextEpoch);
    return nextEpoch;
  }

  public setPlaybackState(state: PlaybackState): void {
    Atomics.store(this.ctrl, W.PLAYBACK_STATE, state);
  }
  public setLatencyFrames(latencyFrames: number): void {
    Atomics.store(this.ctrl, W.LATENCY_FRAMES, clampI32NonNegative(latencyFrames));
  }
  public setGainAndCeilingQ16(gainQ16: number, ceilingQ16: number): void {
    Atomics.store(this.ctrl, W.GAIN_Q16, clampI32NonNegative(gainQ16));
    Atomics.store(this.ctrl, W.CEILING_Q16, clampI32NonNegative(ceilingQ16));
  }

  public readClockSnapshot(): ClockSnapshot {
    const s = readMasterClockSnapshot(
      this.ctrl,
      this.sampleRateHz,
      this.lastOriginFrame,
      this.lastPlayheadFrame,
    );
    this.lastOriginFrame = s.originFrame;
    this.lastPlayheadFrame = s.rawPlayheadFrame;
    return s;
  }
}

export const attachAudioSabProducer = (sab: SharedArrayBuffer, cfg: AudioRingConfig) =>
  new AudioSabRingProducer(sab, cfg);
export const attachAudioSabConsumer = (sab: SharedArrayBuffer, cfg: AudioRingConfig) =>
  new AudioSabRingConsumer(sab, cfg);
export const attachAudioSabControl = (sab: SharedArrayBuffer, cfg: AudioRingConfig) =>
  new AudioSabControl(sab, cfg);
