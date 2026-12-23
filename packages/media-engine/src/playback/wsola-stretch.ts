import {
  MAX_WSOLA_SPEED,
  MIN_WSOLA_SPEED,
  WSOLA_FRAME_LEN,
  WSOLA_SEARCH_TOLERANCE,
  WSOLA_SYNTHESIS_HOP,
  type WsolaProcessResult,
} from "./types";

const SILENCE_ENERGY_EPS = 1e-12;
const HOP = WSOLA_SYNTHESIS_HOP;
const FRAME = WSOLA_FRAME_LEN;
const TOL = WSOLA_SEARCH_TOLERANCE;
/** Sized for 16x speed (`512 * 16 + 1024 + 256 = 9,472`) plus headroom. */
const INPUT_BUF_CAPACITY = Math.ceil(HOP * MAX_WSOLA_SPEED) + FRAME + TOL + 2_048;

function buildPeriodicHann(length: number): Float32Array {
  const win = new Float32Array(length);
  for (let n = 0; n < length; n += 1) {
    win[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / length));
  }
  return win;
}

/** Validates audible constant speed supported by pitch-preserving WSOLA (`[0.125, 16.0]`). */
export function isWsolaAudibleSpeed(speed: number): boolean {
  return Number.isFinite(speed) && speed >= MIN_WSOLA_SPEED && speed <= MAX_WSOLA_SPEED;
}

/**
 * Zero-allocation stereo-linked periodic-Hann WSOLA constant-speed time-stretcher (`REQ-TIM-07`).
 *
 * - Bit-exact passthrough when `speed === 1.0`.
 * - Shared mid-channel correlation keeps L/R splices phase-locked (zero stereo image shift).
 * - Reference template stores the **unwindowed** natural continuation `prevNaturalMid[0..HOP]`
 *   so Hann tapering never biases similarity search.
 */
export class WsolaTimeStretcher {
  private speed: number;
  private readonly window: Float32Array;
  private readonly inL: Float32Array;
  private readonly inR: Float32Array;
  private readonly overlapL: Float32Array;
  private readonly overlapR: Float32Array;
  private readonly prevNaturalMid: Float32Array;

  private inLen = 0;
  private analysisPhase = 0;
  private hasPrevTemplate = false;

  public constructor(initialSpeed = 1.0) {
    this.speed = 1.0;
    this.window = buildPeriodicHann(FRAME);
    this.inL = new Float32Array(INPUT_BUF_CAPACITY);
    this.inR = new Float32Array(INPUT_BUF_CAPACITY);
    this.overlapL = new Float32Array(HOP);
    this.overlapR = new Float32Array(HOP);
    this.prevNaturalMid = new Float32Array(HOP);
    this.setConstantSpeed(initialSpeed);
  }

  public getSpeed(): number {
    return this.speed;
  }

  public getBufferedInputFrames(): number {
    return this.inLen;
  }

  public setConstantSpeed(speed: number): void {
    if (!isWsolaAudibleSpeed(speed)) {
      throw new RangeError(
        `WSOLA speed must be finite in [${MIN_WSOLA_SPEED}, ${MAX_WSOLA_SPEED}], got ${speed}.`,
      );
    }
    if (speed !== this.speed) {
      this.speed = speed;
      this.reset();
    }
  }

  /** Clears overlap tail, unwindowed template, and phase cursor cleanly on seek/epoch change. */
  public reset(): void {
    this.inLen = 0;
    this.analysisPhase = 0;
    this.hasPrevTemplate = false;
    this.overlapL.fill(0);
    this.overlapR.fill(0);
    this.prevNaturalMid.fill(0);
  }

  /**
   * Processes stereo PCM bounded strictly by caller output slice capacity.
   * Returns exact `{ consumedInputFrames, producedOutputFrames }` with zero allocations.
   */
  public process(
    srcL: Float32Array,
    srcR: Float32Array,
    srcFrames: number,
    dstL: Float32Array,
    dstR: Float32Array,
  ): WsolaProcessResult {
    const outCap = Math.min(dstL.length, dstR.length);
    const inCap = Math.min(srcFrames, srcL.length, srcR.length);
    if (this.speed === 1.0) {
      return this.copyBypass(srcL, srcR, inCap, dstL, dstR, outCap);
    }

    let srcCursor = 0;
    let outCursor = 0;

    while (outCursor + HOP <= outCap) {
      srcCursor += this.appendInput(srcL, srcR, srcCursor, inCap);
      const nominalPos = Math.round(this.analysisPhase);
      if (this.inLen < nominalPos + TOL + FRAME) break;

      const bestPos = this.hasPrevTemplate ? this.findBestSplicePos(nominalPos) : nominalPos;
      this.synthesizeHop(bestPos, dstL, dstR, outCursor);
      outCursor += HOP;
      this.analysisPhase += HOP * this.speed;
      this.compactInputBuffer();
    }

    return {
      consumedInputFrames: srcCursor,
      producedOutputFrames: outCursor,
      bufferedInputFrames: this.inLen,
    };
  }

  private copyBypass(
    srcL: Float32Array,
    srcR: Float32Array,
    inCap: number,
    dstL: Float32Array,
    dstR: Float32Array,
    outCap: number,
  ): WsolaProcessResult {
    const copyCount = Math.min(inCap, outCap);
    for (let i = 0; i < copyCount; i += 1) {
      dstL[i] = srcL[i] ?? 0;
      dstR[i] = srcR[i] ?? 0;
    }
    return {
      consumedInputFrames: copyCount,
      producedOutputFrames: copyCount,
      bufferedInputFrames: 0,
    };
  }

  private appendInput(
    srcL: Float32Array,
    srcR: Float32Array,
    srcCursor: number,
    inCap: number,
  ): number {
    const take = Math.min(INPUT_BUF_CAPACITY - this.inLen, inCap - srcCursor);
    for (let i = 0; i < take; i += 1) {
      this.inL[this.inLen + i] = srcL[srcCursor + i] ?? 0;
      this.inR[this.inLen + i] = srcR[srcCursor + i] ?? 0;
    }
    this.inLen += take;
    return take;
  }

  private findBestSplicePos(nominalPos: number): number {
    let refEnergy = 0;
    for (let i = 0; i < HOP; i += 1) {
      const r = this.prevNaturalMid[i] ?? 0;
      refEnergy += r * r;
    }
    if (refEnergy < SILENCE_ENERGY_EPS) {
      return Math.max(0, nominalPos);
    }

    const minStart = Math.max(0, nominalPos - TOL);
    const maxStart = Math.min(this.inLen - FRAME, nominalPos + TOL);
    let bestPos = Math.max(minStart, Math.min(maxStart, nominalPos));
    let bestScore = Number.NEGATIVE_INFINITY;

    for (let cand = minStart; cand <= maxStart; cand += 1) {
      const score = this.scoreCandidate(cand);
      if (score > bestScore) {
        bestScore = score;
        bestPos = cand;
      }
    }
    return bestPos;
  }

  private scoreCandidate(startPos: number): number {
    let dot = 0;
    let candEnergy = 0;
    for (let i = 0; i < HOP; i += 1) {
      const mid = 0.5 * ((this.inL[startPos + i] ?? 0) + (this.inR[startPos + i] ?? 0));
      const ref = this.prevNaturalMid[i] ?? 0;
      dot += mid * ref;
      candEnergy += mid * mid;
    }
    if (candEnergy < SILENCE_ENERGY_EPS) return 0;
    return dot / Math.sqrt(candEnergy);
  }

  private saveOverlapAndNaturalTail(bestPos: number): void {
    for (let i = 0; i < HOP; i += 1) {
      const idx = bestPos + HOP + i;
      const sL = this.inL[idx] ?? 0;
      const sR = this.inR[idx] ?? 0;
      const wTail = this.window[HOP + i] ?? 0;
      this.overlapL[i] = sL * wTail;
      this.overlapR[i] = sR * wTail;
      // Save UNWINDOWED natural continuation for next similarity search.
      this.prevNaturalMid[i] = 0.5 * (sL + sR);
    }
  }

  private synthesizeHop(
    bestPos: number,
    dstL: Float32Array,
    dstR: Float32Array,
    outOffset: number,
  ): void {
    for (let i = 0; i < HOP; i += 1) {
      const wHead = this.hasPrevTemplate ? (this.window[i] ?? 0) : 1;
      dstL[outOffset + i] = (this.overlapL[i] ?? 0) + (this.inL[bestPos + i] ?? 0) * wHead;
      dstR[outOffset + i] = (this.overlapR[i] ?? 0) + (this.inR[bestPos + i] ?? 0) * wHead;
    }
    this.saveOverlapAndNaturalTail(bestPos);
    this.hasPrevTemplate = true;
  }

  private compactInputBuffer(): void {
    const keepStart = Math.floor(this.analysisPhase) - TOL;
    if (keepStart <= 0) return;
    const drop = Math.min(keepStart, this.inLen);
    this.inL.copyWithin(0, drop, this.inLen);
    this.inR.copyWithin(0, drop, this.inLen);
    this.inLen -= drop;
    this.analysisPhase -= drop;
  }
}
