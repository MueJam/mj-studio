import {
  type ApplyDuckingParams,
  DEFAULT_ATTACK_MS,
  DEFAULT_LOOKAHEAD_MS,
  DEFAULT_RELEASE_MS,
  DEFAULT_SAMPLE_RATE_HZ,
  type DuckingParams,
  ENVELOPE_EPSILON,
  type IDuckingProcessorPort,
} from "./types";

interface NormalizedDuckingConfig {
  readonly thresholdDb: number;
  readonly ratio: number;
  readonly kneeWidthDb: number;
  readonly attackMs: number;
  readonly releaseMs: number;
  readonly lookaheadMs: number;
  readonly sampleRateHz: number;
}

/** Computes the 1-pole exponential smoothing coefficient `alpha = exp(-1 / (fs * tau))`. */
export function computeOnePoleAlpha(sampleRateHz: number, timeConstantMs: number): number {
  if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    throw new RangeError(`sampleRateHz must be finite and > 0, received ${sampleRateHz}`);
  }
  if (!Number.isFinite(timeConstantMs)) {
    throw new RangeError(`timeConstantMs must be finite, received ${timeConstantMs}`);
  }
  if (timeConstantMs <= 0) {
    return 0;
  }
  return Math.exp(-1 / (sampleRateHz * (timeConstantMs / 1000)));
}

function computeKneeGainReductionDb(
  levelDb: number,
  thresholdDb: number,
  slope: number,
  kneeWidthDb: number,
  halfKneeDb: number,
  kneeDenomDb: number,
): number {
  if (slope === 0) {
    return 0;
  }
  if (kneeWidthDb === 0) {
    return levelDb > thresholdDb ? -slope * (levelDb - thresholdDb) : 0;
  }
  if (levelDb <= thresholdDb - halfKneeDb) {
    return 0;
  }
  if (Math.abs(levelDb - thresholdDb) <= halfKneeDb) {
    const kneeOffsetDb = levelDb - thresholdDb + halfKneeDb;
    return -(slope * kneeOffsetDb * kneeOffsetDb) / kneeDenomDb;
  }
  return -slope * (levelDb - thresholdDb);
}

/**
 * Evaluates Giannoulis et al. (JAES 2012) C1-continuous quadratic soft-knee gain reduction in dB.
 * Returns `0` when `ratio === 1` (bypass) and a hard knee when `kneeWidthDb === 0`.
 */
export function computeSoftKneeGainReductionDb(
  levelDb: number,
  params: Pick<DuckingParams, "thresholdDb" | "ratio" | "kneeWidthDb">,
): number {
  if (params.ratio === 1) {
    return 0;
  }
  const slope = 1 - 1 / params.ratio;
  const halfKneeDb = params.kneeWidthDb * 0.5;
  const kneeDenomDb = 2 * params.kneeWidthDb;
  return computeKneeGainReductionDb(
    levelDb,
    params.thresholdDb,
    slope,
    params.kneeWidthDb,
    halfKneeDb,
    kneeDenomDb,
  );
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be finite, received ${value}`);
  }
}

function assertFiniteMin(name: string, value: number, min: number): void {
  if (!Number.isFinite(value) || value < min) {
    throw new RangeError(`${name} must be finite and >= ${min}, received ${value}`);
  }
}

function assertFinitePositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be finite and > 0, received ${value}`);
  }
}

function stepLinearEnvelope(
  prevEnvelopeLin: number,
  leftSample: number,
  rightSample: number,
  alphaAttack: number,
  oneMinusAlphaAttack: number,
  alphaRelease: number,
  oneMinusAlphaRelease: number,
): number {
  const rawPeak = Math.max(Math.abs(leftSample), Math.abs(rightSample));
  const safePeak = Number.isFinite(rawPeak) ? rawPeak : 0;
  return safePeak > prevEnvelopeLin
    ? oneMinusAlphaAttack * safePeak + alphaAttack * prevEnvelopeLin
    : oneMinusAlphaRelease * safePeak + alphaRelease * prevEnvelopeLin;
}

function computeDuckingGainLin(
  envelopeLin: number,
  thresholdDb: number,
  slope: number,
  kneeWidthDb: number,
  halfKneeDb: number,
  kneeDenomDb: number,
): number {
  const levelDb = 20 * Math.log10(envelopeLin + ENVELOPE_EPSILON);
  const grDb = computeKneeGainReductionDb(
    levelDb,
    thresholdDb,
    slope,
    kneeWidthDb,
    halfKneeDb,
    kneeDenomDb,
  );
  return grDb === 0 ? 1 : 10 ** (grDb / 20);
}

function validateDuckingConfig(
  params: DuckingParams,
  sampleRateHz: number,
): NormalizedDuckingConfig {
  const attackMs = params.attackMs ?? DEFAULT_ATTACK_MS;
  const releaseMs = params.releaseMs ?? DEFAULT_RELEASE_MS;
  const lookaheadMs = params.lookaheadMs ?? DEFAULT_LOOKAHEAD_MS;

  assertFinitePositive("sampleRateHz", sampleRateHz);
  assertFinite("thresholdDb", params.thresholdDb);
  assertFiniteMin("ratio", params.ratio, 1);
  assertFiniteMin("kneeWidthDb", params.kneeWidthDb, 0);
  assertFiniteMin("lookaheadMs", lookaheadMs, 0);
  assertFiniteMin("attackMs", attackMs, 0);
  assertFiniteMin("releaseMs", releaseMs, 0);

  return {
    thresholdDb: params.thresholdDb,
    ratio: params.ratio,
    kneeWidthDb: params.kneeWidthDb,
    attackMs,
    releaseMs,
    lookaheadMs,
    sampleRateHz,
  };
}

function assertSidechainBounds(
  sidechainLeft: Float32Array,
  sidechainRight: Float32Array,
  frameCount: number,
  lookaheadFrames: number,
): void {
  if (!Number.isInteger(frameCount) || frameCount < 0) {
    throw new RangeError(`frameCount must be a non-negative integer, received ${frameCount}`);
  }
  const requiredFrames = frameCount + lookaheadFrames;
  if (sidechainLeft.length < requiredFrames || sidechainRight.length < requiredFrames) {
    throw new RangeError(
      `Sidechain buffers require at least ${requiredFrames} samples (got L=${sidechainLeft.length}, R=${sidechainRight.length})`,
    );
  }
}

/**
 * Eq. (4) branching 1-pole linear envelope detector with lookahead and Giannoulis quadratic
 * soft-knee gain reduction. Performs zero heap allocations inside per-sample processing loops.
 */
export class SoftKneeDucker implements IDuckingProcessorPort {
  private readonly lookaheadFramesCount: number;
  private readonly alphaAttack: number;
  private readonly oneMinusAlphaAttack: number;
  private readonly alphaRelease: number;
  private readonly oneMinusAlphaRelease: number;
  private readonly thresholdDb: number;
  private readonly ratio: number;
  private readonly slope: number;
  private readonly kneeWidthDb: number;
  private readonly halfKneeDb: number;
  private readonly kneeDenomDb: number;
  private prevEnvelopeLin = 0;

  public constructor(params: DuckingParams, sampleRateHz = DEFAULT_SAMPLE_RATE_HZ) {
    const config = validateDuckingConfig(params, sampleRateHz);
    this.lookaheadFramesCount = Math.round(config.sampleRateHz * (config.lookaheadMs / 1000));
    this.alphaAttack = computeOnePoleAlpha(config.sampleRateHz, config.attackMs);
    this.oneMinusAlphaAttack = 1 - this.alphaAttack;
    this.alphaRelease = computeOnePoleAlpha(config.sampleRateHz, config.releaseMs);
    this.oneMinusAlphaRelease = 1 - this.alphaRelease;
    this.thresholdDb = config.thresholdDb;
    this.ratio = config.ratio;
    this.slope = 1 - 1 / config.ratio;
    this.kneeWidthDb = config.kneeWidthDb;
    this.halfKneeDb = config.kneeWidthDb * 0.5;
    this.kneeDenomDb = 2 * config.kneeWidthDb;
  }

  public get lookaheadFrames(): number {
    return this.lookaheadFramesCount;
  }

  public get envelopeLin(): number {
    return this.prevEnvelopeLin;
  }

  public reset(): void {
    this.prevEnvelopeLin = 0;
  }

  public advanceEnvelopeOnly(
    sidechainLeft: Float32Array,
    sidechainRight: Float32Array,
    frameCount: number,
  ): void {
    const lookaheadFrames = this.lookaheadFramesCount;
    assertSidechainBounds(sidechainLeft, sidechainRight, frameCount, lookaheadFrames);

    const alphaAttack = this.alphaAttack;
    const oneMinusAlphaAttack = this.oneMinusAlphaAttack;
    const alphaRelease = this.alphaRelease;
    const oneMinusAlphaRelease = this.oneMinusAlphaRelease;
    let envLin = this.prevEnvelopeLin;

    for (let i = 0; i < frameCount; i += 1) {
      const lookaheadIdx = i + lookaheadFrames;
      envLin = stepLinearEnvelope(
        envLin,
        sidechainLeft[lookaheadIdx] ?? 0,
        sidechainRight[lookaheadIdx] ?? 0,
        alphaAttack,
        oneMinusAlphaAttack,
        alphaRelease,
        oneMinusAlphaRelease,
      );
    }

    this.prevEnvelopeLin = envLin;
  }

  public applyDuckingInPlace(params: ApplyDuckingParams): void {
    const { musicLeft, musicRight, sidechainLeft, sidechainRight, frameCount } = params;
    const lookaheadFrames = this.lookaheadFramesCount;
    assertSidechainBounds(sidechainLeft, sidechainRight, frameCount, lookaheadFrames);
    if (musicLeft.length < frameCount || musicRight.length < frameCount) {
      throw new RangeError(
        `Music buffers require at least ${frameCount} samples (got L=${musicLeft.length}, R=${musicRight.length})`,
      );
    }
    if (this.ratio === 1) {
      this.advanceEnvelopeOnly(sidechainLeft, sidechainRight, frameCount);
      return;
    }

    this.applyDuckingLoop(musicLeft, musicRight, sidechainLeft, sidechainRight, frameCount);
  }

  private applyDuckingLoop(
    musicLeft: Float32Array,
    musicRight: Float32Array,
    sidechainLeft: Float32Array,
    sidechainRight: Float32Array,
    frameCount: number,
  ): void {
    const lookaheadFrames = this.lookaheadFramesCount;
    const alphaAttack = this.alphaAttack;
    const oneMinusAlphaAttack = this.oneMinusAlphaAttack;
    const alphaRelease = this.alphaRelease;
    const oneMinusAlphaRelease = this.oneMinusAlphaRelease;
    const thresholdDb = this.thresholdDb;
    const slope = this.slope;
    const kneeWidthDb = this.kneeWidthDb;
    const halfKneeDb = this.halfKneeDb;
    const kneeDenomDb = this.kneeDenomDb;
    let envLin = this.prevEnvelopeLin;

    for (let i = 0; i < frameCount; i += 1) {
      const lookaheadIdx = i + lookaheadFrames;
      envLin = stepLinearEnvelope(
        envLin,
        sidechainLeft[lookaheadIdx] ?? 0,
        sidechainRight[lookaheadIdx] ?? 0,
        alphaAttack,
        oneMinusAlphaAttack,
        alphaRelease,
        oneMinusAlphaRelease,
      );
      const gainLin = computeDuckingGainLin(
        envLin,
        thresholdDb,
        slope,
        kneeWidthDb,
        halfKneeDb,
        kneeDenomDb,
      );
      musicLeft[i] = (musicLeft[i] ?? 0) * gainLin;
      musicRight[i] = (musicRight[i] ?? 0) * gainLin;
    }

    this.prevEnvelopeLin = envLin;
  }
}
