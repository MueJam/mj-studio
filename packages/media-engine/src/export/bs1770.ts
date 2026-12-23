import { INTERNAL_CEILING_SAFETY_MARGIN_DB } from "./true-peak-limiter";
import {
  BS1770_ABSOLUTE_GATE_LKFS,
  BS1770_BLOCK_MS,
  BS1770_HOP_MS,
  BS1770_RELATIVE_GATE_LU,
  type Bs1770Measurement,
  DEFAULT_MAX_LIMITER_GR_DB,
  DEFAULT_SAMPLE_RATE_HZ,
  DEFAULT_TARGET_LUFS,
  DEFAULT_TRUE_PEAK_CEILING_DBTP,
  ExportError,
  type MasteringConfig,
  type MasteringPlan,
  MIN_EXPORT_SAMPLE_RATE_HZ,
} from "./types";

const LKFS_OFFSET_DB = -0.691;
const ABSOLUTE_GATE_POWER = 10 ** ((BS1770_ABSOLUTE_GATE_LKFS - LKFS_OFFSET_DB) / 10);

export interface BiquadCoeffs {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

export interface KWeightingCoeffs {
  readonly pre: BiquadCoeffs;
  readonly rlb: BiquadCoeffs;
}

/** Exact ITU-R BS.1770-4 Annex 1 coefficients at 48 kHz; bilinear transform for other rates. */
export function createKWeightingCoeffs(sampleRateHz: number): KWeightingCoeffs {
  if (!Number.isFinite(sampleRateHz) || sampleRateHz < MIN_EXPORT_SAMPLE_RATE_HZ) {
    throw new ExportError(
      "INVALID_EXPORT_CONFIG",
      `sampleRateHz must be finite and >= ${MIN_EXPORT_SAMPLE_RATE_HZ}, got ${sampleRateHz}.`,
    );
  }
  if (sampleRateHz === 48_000) {
    return {
      pre: {
        b0: 1.53512485958697,
        b1: -2.69169618940638,
        b2: 1.19839281085285,
        a1: -1.69065929318241,
        a2: 0.73248077421585,
      },
      rlb: {
        b0: 1.0,
        b1: -2.0,
        b2: 1.0,
        a1: -1.99004745483398,
        a2: 0.99007225036621,
      },
    };
  }
  const f0Pre = 1681.974450955533;
  const gainPre = 3.999843853973347;
  const qPre = 0.7071752369554196;
  const kPre = Math.tan((Math.PI * f0Pre) / sampleRateHz);
  const vh = 10 ** (gainPre / 20);
  const vb = vh ** 0.4996667741545416;
  const a0Pre = 1 + kPre / qPre + kPre * kPre;

  const f0Rlb = 38.13547087602444;
  const qRlb = 0.5003270373238773;
  const kRlb = Math.tan((Math.PI * f0Rlb) / sampleRateHz);
  const a0Rlb = 1 + kRlb / qRlb + kRlb * kRlb;

  return {
    pre: {
      b0: (vh + (vb * kPre) / qPre + kPre * kPre) / a0Pre,
      b1: (2 * (kPre * kPre - vh)) / a0Pre,
      b2: (vh - (vb * kPre) / qPre + kPre * kPre) / a0Pre,
      a1: (2 * (kPre * kPre - 1)) / a0Pre,
      a2: (1 - kPre / qPre + kPre * kPre) / a0Pre,
    },
    rlb: {
      b0: 1.0,
      b1: -2.0,
      b2: 1.0,
      a1: (2 * (kRlb * kRlb - 1)) / a0Rlb,
      a2: (1 - kRlb / qRlb + kRlb * kRlb) / a0Rlb,
    },
  };
}

function powerToLkfs(meanPower: number): number {
  return LKFS_OFFSET_DB + 10 * Math.log10(meanPower);
}

function averageAboveThreshold(
  blocks: readonly number[],
  threshold: number,
): { readonly count: number; readonly mean: number } {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    const p = blocks[i] ?? 0;
    if (p > threshold) {
      sum += p;
      count += 1;
    }
  }
  return { count, mean: count > 0 ? sum / count : 0 };
}

/**
 * Zero-allocation stereo ITU-R BS.1770-4 K-weighted gating loudness meter.
 * Retains only one scalar `f64` block power per `100 ms` hop (`~288 KiB` for 1 hr).
 */
export class Bs1770LoudnessMeter {
  public readonly sampleRateHz: number;
  private readonly pre: BiquadCoeffs;
  private readonly rlb: BiquadCoeffs;
  private readonly hopSamples: number;
  private readonly blocksPerWindow: number;
  private readonly hopPowers = new Float64Array(4);
  private readonly blockPowers: number[] = [];

  private preS1L = 0;
  private preS2L = 0;
  private rlbS1L = 0;
  private rlbS2L = 0;
  private preS1R = 0;
  private preS2R = 0;
  private rlbS1R = 0;
  private rlbS2R = 0;

  private hopAccum = 0;
  private hopCount = 0;
  private hopRingIdx = 0;
  private hopsFilled = 0;

  public constructor(sampleRateHz: number = DEFAULT_SAMPLE_RATE_HZ) {
    const coeffs = createKWeightingCoeffs(sampleRateHz);
    this.sampleRateHz = sampleRateHz;
    this.pre = coeffs.pre;
    this.rlb = coeffs.rlb;
    this.blocksPerWindow = Math.round(BS1770_BLOCK_MS / BS1770_HOP_MS);
    this.hopSamples = Math.max(1, Math.round((sampleRateHz * BS1770_HOP_MS) / 1_000));
  }

  public reset(): void {
    this.preS1L = 0;
    this.preS2L = 0;
    this.rlbS1L = 0;
    this.rlbS2L = 0;
    this.preS1R = 0;
    this.preS2R = 0;
    this.rlbS1R = 0;
    this.rlbS2R = 0;
    this.hopAccum = 0;
    this.hopCount = 0;
    this.hopRingIdx = 0;
    this.hopsFilled = 0;
    this.hopPowers.fill(0);
    this.blockPowers.length = 0;
  }

  public processStereoChunk(left: Float32Array, right: Float32Array, frameCount: number): void {
    if (
      !Number.isInteger(frameCount) ||
      frameCount < 0 ||
      frameCount > left.length ||
      frameCount > right.length
    ) {
      throw new ExportError(
        "INVALID_EXPORT_CONFIG",
        `Invalid frameCount ${frameCount} for stereo chunk.`,
      );
    }
    const { pre, rlb } = this;
    for (let i = 0; i < frameCount; i += 1) {
      const xl = left[i] ?? 0;
      const xr = right[i] ?? 0;
      if (!Number.isFinite(xl) || !Number.isFinite(xr)) {
        throw new ExportError(
          "INVALID_EXPORT_CONFIG",
          "Non-finite audio sample in BS.1770-4 meter.",
        );
      }
      const pL = pre.b0 * xl + this.preS1L;
      this.preS1L = pre.b1 * xl - pre.a1 * pL + this.preS2L;
      this.preS2L = pre.b2 * xl - pre.a2 * pL;
      const yL = rlb.b0 * pL + this.rlbS1L;
      this.rlbS1L = rlb.b1 * pL - rlb.a1 * yL + this.rlbS2L;
      this.rlbS2L = rlb.b2 * pL - rlb.a2 * yL;

      const pR = pre.b0 * xr + this.preS1R;
      this.preS1R = pre.b1 * xr - pre.a1 * pR + this.preS2R;
      this.preS2R = pre.b2 * xr - pre.a2 * pR;
      const yR = rlb.b0 * pR + this.rlbS1R;
      this.rlbS1R = rlb.b1 * pR - rlb.a1 * yR + this.rlbS2R;
      this.rlbS2R = rlb.b2 * pR - rlb.a2 * yR;

      // Dual-mono/stereo weighting: G_L = G_R = 1.0.
      this.hopAccum += yL * yL + yR * yR;
      this.hopCount += 1;
      if (this.hopCount === this.hopSamples) {
        this.commitCompletedHop();
      }
    }
  }

  private commitCompletedHop(): void {
    this.hopPowers[this.hopRingIdx] = this.hopAccum / this.hopSamples;
    this.hopRingIdx = (this.hopRingIdx + 1) % this.blocksPerWindow;
    this.hopAccum = 0;
    this.hopCount = 0;
    this.hopsFilled = Math.min(this.blocksPerWindow, this.hopsFilled + 1);
    if (this.hopsFilled === this.blocksPerWindow) {
      let sum = 0;
      for (let k = 0; k < this.blocksPerWindow; k += 1) {
        sum += this.hopPowers[k] ?? 0;
      }
      this.blockPowers.push(sum / this.blocksPerWindow);
    }
  }

  public finalize(): Bs1770Measurement {
    const totalBlocks = this.blockPowers.length;
    if (totalBlocks === 0) {
      return {
        integratedLufs: null,
        absoluteBlockCount: 0,
        gatedBlockCount: 0,
        totalBlocks: 0,
        normalizationSkipped: true,
      };
    }
    const abs = averageAboveThreshold(this.blockPowers, ABSOLUTE_GATE_POWER);
    if (abs.count === 0) {
      return {
        integratedLufs: null,
        absoluteBlockCount: 0,
        gatedBlockCount: 0,
        totalBlocks,
        normalizationSkipped: true,
      };
    }
    const relThresh =
      10 ** ((powerToLkfs(abs.mean) + BS1770_RELATIVE_GATE_LU - LKFS_OFFSET_DB) / 10);
    const rel = averageAboveThreshold(this.blockPowers, relThresh);
    if (rel.count === 0) {
      return {
        integratedLufs: null,
        absoluteBlockCount: abs.count,
        gatedBlockCount: 0,
        totalBlocks,
        normalizationSkipped: true,
      };
    }
    return {
      integratedLufs: powerToLkfs(rel.mean),
      absoluteBlockCount: abs.count,
      gatedBlockCount: rel.count,
      totalBlocks,
      normalizationSkipped: false,
    };
  }
}

/** Computes capped makeup gain honoring Eq. (5) `-14 LUFS`, `-1.0 dBTP`, and `<= 3 dB` transient protection. */
export function computeMasteringPlan(
  measurement: Bs1770Measurement,
  rawTruePeakDbtp: number,
  config?: MasteringConfig,
): MasteringPlan {
  const targetLufs = config?.targetLufs ?? DEFAULT_TARGET_LUFS;
  const ceilingDbtp = config?.ceilingDbtp ?? DEFAULT_TRUE_PEAK_CEILING_DBTP;
  const maxLimiterGrDb = config?.maxLimiterGrDb ?? DEFAULT_MAX_LIMITER_GR_DB;
  if (
    !Number.isFinite(targetLufs) ||
    !Number.isFinite(ceilingDbtp) ||
    !Number.isFinite(maxLimiterGrDb) ||
    maxLimiterGrDb < 0 ||
    Number.isNaN(rawTruePeakDbtp) ||
    rawTruePeakDbtp === Number.POSITIVE_INFINITY
  ) {
    throw new ExportError(
      "INVALID_EXPORT_CONFIG",
      "Invalid non-finite mastering configuration or peak input.",
    );
  }
  if (measurement.normalizationSkipped || measurement.integratedLufs === null) {
    return {
      makeupGainDb: 0,
      makeupGainLinear: 1,
      desiredGainDb: 0,
      peakCapped: false,
      normalizationSkipped: true,
      targetLufs,
      ceilingDbtp,
      maxLimiterGrDb,
    };
  }
  const desiredGainDb = targetLufs - measurement.integratedLufs;
  const maxAllowedGainDb =
    rawTruePeakDbtp === Number.NEGATIVE_INFINITY
      ? Number.POSITIVE_INFINITY
      : ceilingDbtp - INTERNAL_CEILING_SAFETY_MARGIN_DB + maxLimiterGrDb - rawTruePeakDbtp;
  const peakCapped = desiredGainDb > maxAllowedGainDb;
  const makeupGainDb = peakCapped ? maxAllowedGainDb : desiredGainDb;
  return {
    makeupGainDb,
    makeupGainLinear: 10 ** (makeupGainDb / 20),
    desiredGainDb,
    peakCapped,
    normalizationSkipped: false,
    targetLufs,
    ceilingDbtp,
    maxLimiterGrDb,
  };
}
