import { ASR_SAMPLE_RATE_HZ } from "./types";

/** Sample bounds for one overlapping ASR window and its owned non-overlapping core. */
export interface WindowBounds {
  readonly windowStartSample: number;
  readonly windowEndSample: number;
  readonly coreStartSample: number;
  readonly coreEndSample: number;
  readonly isLast: boolean;
}

/** Compute contiguous owned core bounds so adjacent windows never duplicate or drop samples. */
export function computeWindowBounds(
  windowStartSample: number,
  windowSamples: number,
  overlapSamples: number,
  totalSamples: number,
): WindowBounds {
  const windowEndSample = Math.min(totalSamples, windowStartSample + windowSamples);
  const isFirst = windowStartSample === 0;
  const isLast = windowEndSample >= totalSamples;
  const halfOverlap = Math.floor(overlapSamples / 2);
  const coreStartSample = isFirst ? 0 : windowStartSample + halfOverlap;
  const coreEndSample = isLast ? totalSamples : windowEndSample - (overlapSamples - halfOverlap);
  return { windowStartSample, windowEndSample, coreStartSample, coreEndSample, isLast };
}

/** Slice the window's owned core from the resampled `16 kHz` buffer. */
export function sliceCore16kHz(
  pcm16kHz: Float32Array,
  bounds: WindowBounds,
  sourceRateHz: number,
): Float32Array {
  const relStart = bounds.coreStartSample - bounds.windowStartSample;
  const relEnd = bounds.coreEndSample - bounds.windowStartSample;
  const startIdx = Math.max(0, Math.round((relStart * ASR_SAMPLE_RATE_HZ) / sourceRateHz));
  const endIdx = Math.min(
    pcm16kHz.length,
    Math.round((relEnd * ASR_SAMPLE_RATE_HZ) / sourceRateHz),
  );
  return endIdx > startIdx ? pcm16kHz.subarray(startIdx, endIdx) : new Float32Array(0);
}
