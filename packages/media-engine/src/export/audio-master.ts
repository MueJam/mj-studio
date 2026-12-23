import { Bs1770LoudnessMeter, computeMasteringPlan } from "./bs1770";
import { TruePeakLimiter4x, TruePeakMeter4x } from "./true-peak-limiter";
import {
  type Bs1770Measurement,
  ExportError,
  type IExportAudioSource,
  type MasteringConfig,
  type MasteringPlan,
  type MasteringReport,
  type StereoPcmChunk,
} from "./types";

export interface AudioPass1Result {
  readonly sampleRateHz: number;
  readonly totalFrames: number;
  readonly measurement: Bs1770Measurement;
  readonly rawTruePeakDbtp: number;
  readonly plan: MasteringPlan;
  readonly config: MasteringConfig | undefined;
}

function assertChunkMatchesRate(chunk: StereoPcmChunk, expectedRateHz: number): void {
  if (chunk.sampleRateHz !== expectedRateHz) {
    throw new ExportError(
      "INVALID_EXPORT_CONFIG",
      `Audio chunk sampleRateHz (${chunk.sampleRateHz}) != source (${expectedRateHz}).`,
    );
  }
  if (
    !Number.isInteger(chunk.frameCount) ||
    chunk.frameCount < 0 ||
    chunk.frameCount > chunk.left.length ||
    chunk.frameCount > chunk.right.length
  ) {
    throw new ExportError(
      "INVALID_EXPORT_CONFIG",
      `Invalid audio chunk frameCount ${chunk.frameCount}.`,
    );
  }
}

/** Pass 1 of Eq. (5): streams rolling 2–4 s chunks, storing only scalar 100 ms block powers. */
export async function runAudioPass1(
  audioSource: IExportAudioSource,
  config?: MasteringConfig,
  signal?: AbortSignal,
): Promise<AudioPass1Result> {
  const sampleRateHz = audioSource.sampleRateHz;
  const meter = new Bs1770LoudnessMeter(sampleRateHz);
  const peakMeter = new TruePeakMeter4x();
  let totalFrames = 0;

  for await (const chunk of audioSource.openPass(signal)) {
    if (signal?.aborted) {
      throw new ExportError("EXPORT_ABORTED", "Export aborted during audio Pass 1.");
    }
    assertChunkMatchesRate(chunk, sampleRateHz);
    if (chunk.frameCount === 0) continue;
    meter.processStereoChunk(chunk.left, chunk.right, chunk.frameCount);
    peakMeter.processStereoChunk(chunk.left, chunk.right, chunk.frameCount);
    totalFrames += chunk.frameCount;
  }

  const measurement = meter.finalize();
  const rawTruePeakDbtp = peakMeter.getMaxPeakDbtp();
  const plan = computeMasteringPlan(measurement, rawTruePeakDbtp, config);
  return { sampleRateHz, totalFrames, measurement, rawTruePeakDbtp, plan, config };
}

interface Pass2SessionState {
  readonly sampleRateHz: number;
  readonly limiter: TruePeakLimiter4x;
  readonly postMeter: Bs1770LoudnessMeter;
  readonly postPeakMeter: TruePeakMeter4x;
  readonly pass1: AudioPass1Result;
  readonly signal: AbortSignal | undefined;
  scratchL: Float32Array;
  scratchR: Float32Array;
  finalReport: MasteringReport | null;
}

function ensurePass2Scratch(state: Pass2SessionState, needed: number): void {
  if (state.scratchL.length >= needed) return;
  state.scratchL = new Float32Array(needed);
  state.scratchR = new Float32Array(needed);
}

function meterAndSlicePass2(
  state: Pass2SessionState,
  written: number,
  startFrame: number,
): StereoPcmChunk {
  state.postMeter.processStereoChunk(state.scratchL, state.scratchR, written);
  state.postPeakMeter.processStereoChunk(state.scratchL, state.scratchR, written);
  return {
    left: state.scratchL.subarray(0, written),
    right: state.scratchR.subarray(0, written),
    frameCount: written,
    startFrame,
    sampleRateHz: state.sampleRateHz,
  };
}

function processPass2Chunk(
  state: Pass2SessionState,
  chunk: StereoPcmChunk,
  emittedFrames: number,
): StereoPcmChunk | null {
  if (state.signal?.aborted) {
    throw new ExportError("EXPORT_ABORTED", "Export aborted during audio Pass 2.");
  }
  assertChunkMatchesRate(chunk, state.sampleRateHz);
  if (chunk.frameCount === 0) return null;
  ensurePass2Scratch(state, chunk.frameCount);
  const written = state.limiter.processStereoChunk(
    chunk.left,
    chunk.right,
    state.scratchL,
    state.scratchR,
    chunk.frameCount,
    state.pass1.plan.makeupGainLinear,
  );
  return written > 0 ? meterAndSlicePass2(state, written, emittedFrames) : null;
}

async function* runPass2Generator(
  audioSource: IExportAudioSource,
  state: Pass2SessionState,
): AsyncIterable<StereoPcmChunk> {
  let pass2InputFrames = 0;
  let emittedFrames = 0;
  for await (const chunk of audioSource.openPass(state.signal)) {
    const out = processPass2Chunk(state, chunk, emittedFrames);
    pass2InputFrames += chunk.frameCount;
    if (out !== null) {
      emittedFrames += out.frameCount;
      yield out;
    }
  }
  if (pass2InputFrames !== state.pass1.totalFrames) {
    throw new ExportError(
      "AUDIO_PASS_MISMATCH",
      `Audio Pass 2 frame count (${pass2InputFrames}) != Pass 1 (${state.pass1.totalFrames}).`,
    );
  }
  ensurePass2Scratch(state, state.limiter.lookaheadFrames);
  const flushed = state.limiter.flushInto(state.scratchL, state.scratchR);
  if (flushed > 0) {
    yield meterAndSlicePass2(state, flushed, emittedFrames);
    emittedFrames += flushed;
  }
  state.finalReport = {
    inputLufs: state.pass1.measurement.integratedLufs,
    rawTruePeakDbtp: state.pass1.rawTruePeakDbtp,
    outputLufs: state.postMeter.finalize().integratedLufs,
    outputTruePeakDbtp: state.postPeakMeter.getMaxPeakDbtp(),
    makeupGainDb: state.pass1.plan.makeupGainDb,
    peakCapped: state.pass1.plan.peakCapped,
    normalizationSkipped: state.pass1.plan.normalizationSkipped,
    maxLimiterReductionDb: state.limiter.getMaxReductionDb(),
    totalFrames: emittedFrames,
  };
}

/**
 * Pass 2 of Eq. (5) mastering: re-streams `audioSource` with capped makeup gain + aligned
 * 4× true-peak limiter (`outputFrames === pass1.totalFrames`, 0-sample shift).
 *
 * NOTE: Yielded `StereoPcmChunk.left`/`right` are ephemeral views over reused scratch buffers;
 * callers MUST copy or consume them synchronously before advancing the async iterator.
 */
export function streamMasteredAudioPass2(
  audioSource: IExportAudioSource,
  pass1: AudioPass1Result,
  signal?: AbortSignal,
): {
  readonly chunks: AsyncIterable<StereoPcmChunk>;
  getReport(): MasteringReport;
} {
  const limiter = new TruePeakLimiter4x(pass1.sampleRateHz, {
    ceilingDbtp: pass1.plan.ceilingDbtp,
    lookaheadMs: pass1.config?.lookaheadMs,
    releaseMs: pass1.config?.releaseMs,
  });
  const initCap = Math.max(4_800, limiter.lookaheadFrames + 16);
  const state: Pass2SessionState = {
    sampleRateHz: pass1.sampleRateHz,
    limiter,
    postMeter: new Bs1770LoudnessMeter(pass1.sampleRateHz),
    postPeakMeter: new TruePeakMeter4x(),
    pass1,
    signal,
    scratchL: new Float32Array(initCap),
    scratchR: new Float32Array(initCap),
    finalReport: null,
  };
  return {
    chunks: runPass2Generator(audioSource, state),
    getReport(): MasteringReport {
      if (state.finalReport === null) {
        throw new ExportError("AUDIO_PASS_MISMATCH", "Audio Pass 2 has not completed yet.");
      }
      return state.finalReport;
    },
  };
}
