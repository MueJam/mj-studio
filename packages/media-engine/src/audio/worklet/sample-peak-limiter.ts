import {
  DEFAULT_LIMITER_CEILING_LINEAR,
  DEFAULT_LIMITER_RELEASE_MS,
  DEFAULT_SAMPLE_RATE_HZ,
} from "./types";

/** Compute 1-pole smooth release coefficient `exp(-1 / (fs * tau))`. */
export function computePreviewReleaseAlpha(
  sampleRateHz: number,
  releaseMs: number = DEFAULT_LIMITER_RELEASE_MS,
): number {
  if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    throw new RangeError(`sampleRateHz must be a positive finite number, got ${sampleRateHz}.`);
  }
  if (!Number.isFinite(releaseMs) || releaseMs < 0) {
    throw new RangeError(`releaseMs must be a non-negative finite number, got ${releaseMs}.`);
  }
  if (releaseMs === 0) {
    return 0;
  }
  const tauSec = releaseMs / 1000;
  return Math.exp(-1 / (sampleRateHz * tauSec));
}

/** Replace `NaN` or `+/-Infinity` audio samples with exact `0`. */
export function sanitizeSample(value: number): number {
  if (!Number.isFinite(value) || value === 0) {
    return 0;
  }
  return value;
}

function clampToCeiling(sample: number, ceilingLinear: number): number {
  if (sample === 0) {
    return 0;
  }
  if (sample > ceilingLinear) {
    return ceilingLinear;
  }
  if (sample < -ceilingLinear) {
    return -ceilingLinear;
  }
  return sample;
}

/**
 * Zero-allocation scalar stereo sample-peak preview limiter (`REQ-MED-02`).
 *
 * Uses instant attack (`gain = min(gain, targetGain)`) with a 1-pole smooth
 * release envelope plus a hard final safety clamp so `|y[n]| <= ceilingLinear`
 * holds even on sample 0 of a sudden transient spike.
 */
export class SamplePeakPreviewLimiter {
  private readonly releaseAlpha: number;
  private readonly releaseOneMinusAlpha: number;
  private envelopeGainLinear = 1;

  /** Reusable scalar scratch outputs updated in place by `applyStereoFrame`. */
  public outLeft = 0;
  public outRight = 0;

  constructor(
    sampleRateHz: number = DEFAULT_SAMPLE_RATE_HZ,
    releaseMs: number = DEFAULT_LIMITER_RELEASE_MS,
  ) {
    this.releaseAlpha = computePreviewReleaseAlpha(sampleRateHz, releaseMs);
    this.releaseOneMinusAlpha = 1 - this.releaseAlpha;
  }

  /** Current applied limiter gain scalar in `[0, 1]`. */
  public get currentGainLinear(): number {
    return this.envelopeGainLinear;
  }

  /** Restore limiter gain envelope to unity and clear scratch outputs. */
  public reset(): void {
    this.envelopeGainLinear = 1;
    this.outLeft = 0;
    this.outRight = 0;
  }

  /**
   * Process one stereo frame with zero heap allocations.
   * Updates `this.outLeft` and `this.outRight` and returns the applied gain scalar.
   */
  public applyStereoFrame(
    left: number,
    right: number,
    gainLinear: number,
    ceilingLinear: number = DEFAULT_LIMITER_CEILING_LINEAR,
  ): number {
    if (!Number.isFinite(ceilingLinear) || ceilingLinear <= 0) {
      this.envelopeGainLinear = 0;
      this.outLeft = 0;
      this.outRight = 0;
      return 0;
    }

    const safeGain = Number.isFinite(gainLinear) && gainLinear > 0 ? gainLinear : 0;
    const cleanLeft = sanitizeSample(sanitizeSample(left) * safeGain);
    const cleanRight = sanitizeSample(sanitizeSample(right) * safeGain);
    const absLeft = cleanLeft < 0 ? -cleanLeft : cleanLeft;
    const absRight = cleanRight < 0 ? -cleanRight : cleanRight;
    const peakLinear = Math.max(absLeft, absRight);
    const targetGain = peakLinear > ceilingLinear ? ceilingLinear / peakLinear : 1;

    if (targetGain < this.envelopeGainLinear) {
      this.envelopeGainLinear = targetGain;
    } else {
      this.envelopeGainLinear =
        this.releaseAlpha * this.envelopeGainLinear + this.releaseOneMinusAlpha * targetGain;
    }

    this.outLeft = clampToCeiling(cleanLeft * this.envelopeGainLinear, ceilingLinear);
    this.outRight = clampToCeiling(cleanRight * this.envelopeGainLinear, ceilingLinear);
    return this.envelopeGainLinear;
  }
}
