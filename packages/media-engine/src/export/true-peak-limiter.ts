import { DEFAULT_SAMPLE_RATE_HZ, ExportError } from "./types";

export const OVERSAMPLE_FACTOR = 4;
export const FIR_TAPS_PER_PHASE = 12;
export const FIR_GROUP_DELAY_SAMPLES = 6;
export const DEFAULT_EXPORT_LOOKAHEAD_MS = 1.5;
export const DEFAULT_EXPORT_LIMITER_RELEASE_MS = 80;
export const INTERNAL_CEILING_SAFETY_MARGIN_DB = 0.1;

/** Converts linear peak amplitude into dBTP (`-Infinity` for `<= 0`). */
export function linearToDbtp(linear: number): number {
  if (linear <= 0) {
    return Number.NEGATIVE_INFINITY;
  }
  return 20 * Math.log10(linear);
}

/**
 * Builds a 4-phase × 12-tap Blackman-windowed sinc FIR normalized to exact
 * unit DC gain per phase (`sum === 1.0`), matching `±0.15 dBTP` BS.1770-4 accuracy.
 */
export function buildPolyphase4xCoeffs(): readonly Float64Array[] {
  const totalTaps = OVERSAMPLE_FACTOR * FIR_TAPS_PER_PHASE;
  const center = (totalTaps - 1) / 2;
  const cutoff = 0.9 / OVERSAMPLE_FACTOR;
  const phases: Float64Array[] = [];

  for (let p = 0; p < OVERSAMPLE_FACTOR; p += 1) {
    const coeffs = new Float64Array(FIR_TAPS_PER_PHASE);
    let sum = 0;
    for (let k = 0; k < FIR_TAPS_PER_PHASE; k += 1) {
      const n = k * OVERSAMPLE_FACTOR + p;
      const x = n - center;
      const sinc = x === 0 ? 1.0 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x);
      const w =
        0.42 -
        0.5 * Math.cos((2 * Math.PI * n) / (totalTaps - 1)) +
        0.08 * Math.cos((4 * Math.PI * n) / (totalTaps - 1));
      const v = sinc * w;
      coeffs[k] = v;
      sum += v;
    }
    for (let k = 0; k < FIR_TAPS_PER_PHASE; k += 1) {
      coeffs[k] = (coeffs[k] ?? 0) / sum;
    }
    phases.push(coeffs);
  }
  return phases;
}

const POLYPHASE_COEFFS = buildPolyphase4xCoeffs();

function evalPhasePeak(history: Float64Array, headIdx: number, coeffs: Float64Array): number {
  let acc = 0;
  for (let k = 0; k < FIR_TAPS_PER_PHASE; k += 1) {
    const idx = (headIdx - k + FIR_TAPS_PER_PHASE) % FIR_TAPS_PER_PHASE;
    acc += (coeffs[k] ?? 0) * (history[idx] ?? 0);
  }
  return acc < 0 ? -acc : acc;
}

/** Zero-allocation 4× oversampled stereo true-peak detector (`REQ-MED-06`). */
export class TruePeakMeter4x {
  private readonly histL = new Float64Array(FIR_TAPS_PER_PHASE);
  private readonly histR = new Float64Array(FIR_TAPS_PER_PHASE);
  private writeIdx = 0;
  private maxPeakLinear = 0;

  public reset(): void {
    this.histL.fill(0);
    this.histR.fill(0);
    this.writeIdx = 0;
    this.maxPeakLinear = 0;
  }

  public getMaxPeakLinear(): number {
    return this.maxPeakLinear;
  }

  public getMaxPeakDbtp(): number {
    return linearToDbtp(this.maxPeakLinear);
  }

  public processStereoSample(left: number, right: number): number {
    if (!Number.isFinite(left) || !Number.isFinite(right)) {
      throw new ExportError("INVALID_EXPORT_CONFIG", "Non-finite audio sample in TruePeakMeter4x.");
    }
    this.histL[this.writeIdx] = left;
    this.histR[this.writeIdx] = right;
    const head = this.writeIdx;
    this.writeIdx = (this.writeIdx + 1) % FIR_TAPS_PER_PHASE;

    const sampleMax = this.evalMaxOversampled(head, Math.max(Math.abs(left), Math.abs(right)));
    if (sampleMax > this.maxPeakLinear) {
      this.maxPeakLinear = sampleMax;
    }
    return sampleMax;
  }

  private evalMaxOversampled(head: number, basePeak: number): number {
    let sampleMax = basePeak;
    for (let p = 0; p < OVERSAMPLE_FACTOR; p += 1) {
      const c = POLYPHASE_COEFFS[p];
      if (c === undefined) continue;
      sampleMax = Math.max(
        sampleMax,
        evalPhasePeak(this.histL, head, c),
        evalPhasePeak(this.histR, head, c),
      );
    }
    return sampleMax;
  }

  public processStereoChunk(left: Float32Array, right: Float32Array, frameCount: number): number {
    if (
      !Number.isInteger(frameCount) ||
      frameCount < 0 ||
      frameCount > left.length ||
      frameCount > right.length
    ) {
      throw new ExportError(
        "INVALID_EXPORT_CONFIG",
        `Invalid frameCount ${frameCount} for true-peak meter.`,
      );
    }
    let chunkMax = 0;
    for (let i = 0; i < frameCount; i += 1) {
      const p = this.processStereoSample(left[i] ?? 0, right[i] ?? 0);
      if (p > chunkMax) chunkMax = p;
    }
    return chunkMax;
  }
}

export interface TruePeakLimiterOptions {
  readonly ceilingDbtp?: number | undefined;
  readonly lookaheadMs?: number | undefined;
  readonly releaseMs?: number | undefined;
}

function clampHard(sample: number, ceiling: number): number {
  if (sample > ceiling) return ceiling;
  if (sample < -ceiling) return -ceiling;
  return sample;
}

/**
 * Zero-allocation 4× oversampled lookahead stereo true-peak limiter.
 *
 * Aligns a fixed-capacity monotonic decreasing peak deque with the 12-tap FIR's
 * 6-sample group delay, ramps attack smoothly across `12` samples with `-0.10 dB`
 * internal headroom to eliminate Gibbs overshoot on impulses, and drops exactly
 * `lookaheadFrames` warmup outputs so `totalEmitted === totalInput` (0-sample shift).
 */
export class TruePeakLimiter4x {
  public readonly lookaheadFrames: number;
  private readonly internalCeilingLinear: number;
  private readonly attackRampSamples: number;
  private readonly releaseAlpha: number;
  private readonly releaseOneMinusAlpha: number;

  private readonly detector = new TruePeakMeter4x();
  private readonly audioFifoL: Float32Array;
  private readonly audioFifoR: Float32Array;
  private fifoIdx = 0;

  // Fixed-capacity monotonic decreasing ring deque storing (sampleIndex, 4x peak).
  private readonly dequeCap: number;
  private readonly dequeIdx: Float64Array;
  private readonly dequeVal: Float64Array;
  private dequeHead = 0;
  private dequeTail = 0;
  private dequeCount = 0;

  private stepCount = 0;
  private warmupRemaining: number;
  private gainLinear = 1;
  private maxReductionDb = 0;

  public constructor(
    sampleRateHz: number = DEFAULT_SAMPLE_RATE_HZ,
    options?: TruePeakLimiterOptions,
  ) {
    const ceilingDbtp = options?.ceilingDbtp ?? -1.0;
    const lookaheadMs = options?.lookaheadMs ?? DEFAULT_EXPORT_LOOKAHEAD_MS;
    const releaseMs = options?.releaseMs ?? DEFAULT_EXPORT_LIMITER_RELEASE_MS;
    if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0 || !Number.isFinite(ceilingDbtp)) {
      throw new ExportError("INVALID_EXPORT_CONFIG", "Invalid TruePeakLimiter4x configuration.");
    }
    this.lookaheadFrames = Math.max(
      2 * FIR_GROUP_DELAY_SAMPLES,
      Math.round((sampleRateHz * Math.max(0.25, lookaheadMs)) / 1_000),
    );
    this.internalCeilingLinear = 10 ** ((ceilingDbtp - INTERNAL_CEILING_SAFETY_MARGIN_DB) / 20);
    this.attackRampSamples = Math.min(
      12,
      Math.max(4, Math.floor((this.lookaheadFrames - FIR_GROUP_DELAY_SAMPLES) / 4)),
    );
    this.releaseAlpha = releaseMs <= 0 ? 0 : Math.exp(-1 / (sampleRateHz * (releaseMs / 1_000)));
    this.releaseOneMinusAlpha = 1 - this.releaseAlpha;

    this.audioFifoL = new Float32Array(this.lookaheadFrames);
    this.audioFifoR = new Float32Array(this.lookaheadFrames);
    this.dequeCap = this.lookaheadFrames + 2;
    this.dequeIdx = new Float64Array(this.dequeCap);
    this.dequeVal = new Float64Array(this.dequeCap);
    this.warmupRemaining = this.lookaheadFrames;
  }

  public reset(): void {
    this.detector.reset();
    this.audioFifoL.fill(0);
    this.audioFifoR.fill(0);
    this.fifoIdx = 0;
    this.dequeHead = 0;
    this.dequeTail = 0;
    this.dequeCount = 0;
    this.stepCount = 0;
    this.warmupRemaining = this.lookaheadFrames;
    this.gainLinear = 1;
    this.maxReductionDb = 0;
  }

  public getMaxReductionDb(): number {
    return this.maxReductionDb;
  }

  private pushDequePeak(step: number, peakVal: number): number {
    const expireBefore = step - this.lookaheadFrames + 1;
    while (this.dequeCount > 0 && (this.dequeIdx[this.dequeHead] ?? 0) < expireBefore) {
      this.dequeHead = (this.dequeHead + 1) % this.dequeCap;
      this.dequeCount -= 1;
    }
    while (this.dequeCount > 0) {
      const back = (this.dequeTail - 1 + this.dequeCap) % this.dequeCap;
      if ((this.dequeVal[back] ?? 0) > peakVal) break;
      this.dequeTail = back;
      this.dequeCount -= 1;
    }
    this.dequeIdx[this.dequeTail] = step;
    this.dequeVal[this.dequeTail] = peakVal;
    this.dequeTail = (this.dequeTail + 1) % this.dequeCap;
    this.dequeCount += 1;
    return this.dequeVal[this.dequeHead] ?? peakVal;
  }

  private updateGainEnvelope(effectivePeak: number): void {
    const targetGain =
      effectivePeak > this.internalCeilingLinear ? this.internalCeilingLinear / effectivePeak : 1.0;
    if (targetGain < this.gainLinear) {
      const attackStep = (1.0 - targetGain) / this.attackRampSamples;
      this.gainLinear = Math.max(this.gainLinear - attackStep, targetGain);
    } else {
      this.gainLinear =
        this.releaseAlpha * this.gainLinear + this.releaseOneMinusAlpha * targetGain;
    }
    if (this.gainLinear < 1.0) {
      const grDb = -20 * Math.log10(Math.max(this.gainLinear, 1e-6));
      if (grDb > this.maxReductionDb) this.maxReductionDb = grDb;
    }
  }

  private stepSample(
    inL: number,
    inR: number,
    outLeft: Float32Array,
    outRight: Float32Array,
    outIdx: number,
  ): number {
    const delayedL = this.audioFifoL[this.fifoIdx] ?? 0;
    const delayedR = this.audioFifoR[this.fifoIdx] ?? 0;
    this.audioFifoL[this.fifoIdx] = inL;
    this.audioFifoR[this.fifoIdx] = inR;
    this.fifoIdx = (this.fifoIdx + 1) % this.lookaheadFrames;

    const detPeak = this.detector.processStereoSample(inL, inR);
    const windowPeak = this.pushDequePeak(this.stepCount, detPeak);
    this.stepCount += 1;

    const delayedPeak = Math.max(Math.abs(delayedL), Math.abs(delayedR));
    this.updateGainEnvelope(Math.max(windowPeak, delayedPeak));

    if (this.warmupRemaining > 0) {
      this.warmupRemaining -= 1;
      return outIdx;
    }
    outLeft[outIdx] = clampHard(delayedL * this.gainLinear, this.internalCeilingLinear);
    outRight[outIdx] = clampHard(delayedR * this.gainLinear, this.internalCeilingLinear);
    return outIdx + 1;
  }

  public processStereoChunk(
    inLeft: Float32Array,
    inRight: Float32Array,
    outLeft: Float32Array,
    outRight: Float32Array,
    frameCount: number,
    makeupGainLinear: number,
  ): number {
    if (
      !Number.isInteger(frameCount) ||
      frameCount < 0 ||
      frameCount > inLeft.length ||
      frameCount > inRight.length ||
      frameCount > outLeft.length ||
      frameCount > outRight.length
    ) {
      throw new ExportError(
        "INVALID_EXPORT_CONFIG",
        `Invalid frameCount ${frameCount} for TruePeakLimiter4x buffers.`,
      );
    }
    if (!Number.isFinite(makeupGainLinear) || makeupGainLinear < 0) {
      throw new ExportError(
        "INVALID_EXPORT_CONFIG",
        `Invalid makeupGainLinear ${makeupGainLinear}.`,
      );
    }
    let outIdx = 0;
    for (let i = 0; i < frameCount; i += 1) {
      const l = (inLeft[i] ?? 0) * makeupGainLinear;
      const r = (inRight[i] ?? 0) * makeupGainLinear;
      if (!Number.isFinite(l) || !Number.isFinite(r)) {
        throw new ExportError("INVALID_EXPORT_CONFIG", "Non-finite sample in TruePeakLimiter4x.");
      }
      outIdx = this.stepSample(l, r, outLeft, outRight, outIdx);
    }
    return outIdx;
  }

  /** Flushes remaining lookahead tail samples (always emits `lookaheadFrames - warmupRemaining`). */
  public flushInto(outLeft: Float32Array, outRight: Float32Array): number {
    if (outLeft.length < this.lookaheadFrames || outRight.length < this.lookaheadFrames) {
      throw new ExportError(
        "INVALID_EXPORT_CONFIG",
        `flushInto buffers must hold at least ${this.lookaheadFrames} frames.`,
      );
    }
    let outIdx = 0;
    for (let i = 0; i < this.lookaheadFrames; i += 1) {
      outIdx = this.stepSample(0, 0, outLeft, outRight, outIdx);
    }
    return outIdx;
  }
}
