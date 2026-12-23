import {
  FLICKS_PER_SECOND,
  type NonNegativeFlicks,
  nonNegativeFlicks,
  secondsToFlicks,
  type TranscriptWord,
} from "@muejam/sdk";
import {
  ASR_SAMPLE_RATE_HZ,
  AsrError,
  MAX_ASR_WORDS,
  MAX_SOURCE_SAMPLE_RATE_HZ,
  MAX_WORD_TEXT_CHARS,
  MIN_SOURCE_SAMPLE_RATE_HZ,
  type RawAsrWord,
} from "./types";

const FIR_HALF_WIDTH = 12;

function assertValidAudioInput(pcm: Float32Array, sourceRateHz: number): void {
  if (
    !Number.isFinite(sourceRateHz) ||
    sourceRateHz < MIN_SOURCE_SAMPLE_RATE_HZ ||
    sourceRateHz > MAX_SOURCE_SAMPLE_RATE_HZ
  ) {
    throw new AsrError(
      "INVALID_AUDIO_INPUT",
      `Unsupported sourceRateHz ${sourceRateHz}; expected [${MIN_SOURCE_SAMPLE_RATE_HZ}, ${MAX_SOURCE_SAMPLE_RATE_HZ}].`,
    );
  }
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = pcm[i] ?? 0;
    if (!Number.isFinite(sample)) {
      throw new AsrError("INVALID_AUDIO_INPUT", `Non-finite PCM sample at index ${i}.`);
    }
  }
}

function sinc(x: number): number {
  if (Math.abs(x) < 1e-8) {
    return 1.0;
  }
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function sampleSincFir(pcm: Float32Array, centerPos: number, cutoffNorm: number): number {
  const centerIdx = Math.floor(centerPos);
  const frac = centerPos - centerIdx;
  let weightedSum = 0;
  let weightTotal = 0;
  for (let k = -FIR_HALF_WIDTH; k <= FIR_HALF_WIDTH; k += 1) {
    const idx = centerIdx + k;
    if (idx < 0 || idx >= pcm.length) {
      continue;
    }
    const delta = k - frac;
    const windowPos = (delta + FIR_HALF_WIDTH) / (2 * FIR_HALF_WIDTH);
    if (windowPos < 0 || windowPos > 1) {
      continue;
    }
    const hann = 0.5 * (1 - Math.cos(2 * Math.PI * windowPos));
    const weight = hann * 2 * cutoffNorm * sinc(2 * cutoffNorm * delta);
    weightedSum += (pcm[idx] ?? 0) * weight;
    weightTotal += weight;
  }
  return weightTotal > 1e-12 ? weightedSum / weightTotal : 0;
}

/**
 * Resample mono PCM to `16 kHz` using a Hann-windowed sinc anti-aliasing low-pass FIR.
 * Each output sample position is computed directly from `(outIdx * sourceRateHz) / 16_000`
 * to prevent cumulative drift across long windows.
 */
export function resampleTo16kHzMono(pcm: Float32Array, sourceRateHz: number): Float32Array {
  assertValidAudioInput(pcm, sourceRateHz);
  if (pcm.length === 0) {
    return new Float32Array(0);
  }
  if (sourceRateHz === ASR_SAMPLE_RATE_HZ) {
    return pcm.slice();
  }
  const outLength = Math.max(1, Math.round((pcm.length * ASR_SAMPLE_RATE_HZ) / sourceRateHz));
  const out = new Float32Array(outLength);
  const cutoffNorm = 0.45 * Math.min(1, ASR_SAMPLE_RATE_HZ / sourceRateHz);
  for (let outIdx = 0; outIdx < outLength; outIdx += 1) {
    const sourcePos = (outIdx * sourceRateHz) / ASR_SAMPLE_RATE_HZ;
    out[outIdx] = sampleSincFir(pcm, sourcePos, cutoffNorm);
  }
  return out;
}

/** Parameters for mapping raw window word timestamps into exact monotonic Flicks. */
export interface AlignRawWordsParams {
  readonly rawWords: readonly RawAsrWord[];
  readonly windowStartSec: number;
  readonly coreStartSec: number;
  readonly coreEndSec: number;
  readonly isLastWindow: boolean;
  readonly totalDurationFlicks: NonNegativeFlicks;
  readonly prevEndFlicks: number;
  readonly nextWordIndex: number;
  readonly remainingBudget?: number;
}

function isMidpointInCore(
  absStartSec: number,
  absEndSec: number,
  coreStartSec: number,
  coreEndSec: number,
  isLastWindow: boolean,
): boolean {
  const midpoint = (absStartSec + absEndSec) * 0.5;
  if (midpoint < coreStartSec) {
    return false;
  }
  return isLastWindow ? midpoint <= coreEndSec : midpoint < coreEndSec;
}

function clampWordBounds(
  absStartSec: number,
  absEndSec: number,
  floorFlicks: number,
  totalDurationFlicks: number,
): { readonly start: number; readonly end: number } | null {
  const rawStart = Math.max(0, Number(secondsToFlicks(absStartSec)));
  const rawEnd = Math.min(totalDurationFlicks, Number(secondsToFlicks(absEndSec)));
  const start = Math.max(floorFlicks, rawStart);
  const end = Math.max(start + 1, rawEnd);
  if (start >= totalDurationFlicks || end > totalDurationFlicks) {
    return null;
  }
  return { start, end };
}

function sanitizeSpeakerId(rawSpeakerId: unknown): string | undefined {
  if (typeof rawSpeakerId !== "string") {
    return undefined;
  }
  const trimmed = rawSpeakerId.trim().slice(0, 64);
  return trimmed.length > 0 ? trimmed : undefined;
}

function toTranscriptWord(
  raw: RawAsrWord,
  bounds: { readonly start: number; readonly end: number },
  wordIndex: number,
): TranscriptWord {
  const confidenceNorm = Math.min(1, Math.max(0, raw.confidenceNorm));
  const speakerId = sanitizeSpeakerId(raw.speakerId);
  const base: TranscriptWord = {
    wordId: `w_${wordIndex}`,
    text: raw.text.trim().slice(0, MAX_WORD_TEXT_CHARS),
    startFlicks: nonNegativeFlicks(bounds.start),
    endFlicks: nonNegativeFlicks(bounds.end),
    confidenceNorm,
  };
  return speakerId !== undefined ? { ...base, speakerId } : base;
}

function resolveCoreWordWindow(
  raw: RawAsrWord,
  params: AlignRawWordsParams,
): { readonly absStart: number; readonly absEnd: number } | null {
  if (!Number.isFinite(raw.startSec) || !Number.isFinite(raw.endSec)) {
    throw new AsrError("INVALID_AUDIO_INPUT", "Raw ASR word contains non-finite timestamps.");
  }
  if (!Number.isFinite(raw.confidenceNorm) || raw.text.trim().length === 0) {
    return null;
  }
  const absStart = params.windowStartSec + raw.startSec;
  const absEnd = params.windowStartSec + Math.max(raw.startSec, raw.endSec);
  const owned = isMidpointInCore(
    absStart,
    absEnd,
    params.coreStartSec,
    params.coreEndSec,
    params.isLastWindow,
  );
  return owned ? { absStart, absEnd } : null;
}

/**
 * Align raw Parakeet window words to exact monotonic `int53` Flicks `[startFlicks, endFlicks)`.
 * Uses midpoint ownership inside `[coreStartSec, coreEndSec)` to deduplicate overlapping windows.
 */
export function alignRawWordsToFlicks(params: AlignRawWordsParams): readonly TranscriptWord[] {
  const budget = Math.min(MAX_ASR_WORDS, params.remainingBudget ?? MAX_ASR_WORDS);
  const aligned: TranscriptWord[] = [];
  let floorFlicks = params.prevEndFlicks;
  let wordIndex = params.nextWordIndex;
  for (const raw of params.rawWords) {
    const window = resolveCoreWordWindow(raw, params);
    if (window === null) {
      continue;
    }
    if (aligned.length >= budget) {
      throw new AsrError("LIMIT_EXCEEDED", `ASR word count exceeded ${MAX_ASR_WORDS}.`);
    }
    const bounds = clampWordBounds(
      window.absStart,
      window.absEnd,
      floorFlicks,
      params.totalDurationFlicks,
    );
    if (bounds === null) {
      continue;
    }
    aligned.push(toTranscriptWord(raw, bounds, wordIndex));
    floorFlicks = bounds.end;
    wordIndex += 1;
  }
  return aligned;
}

/** Compute mean absolute timestamp error (ms) across start and end edges. */
export function computeWordTimestampMaeMs(
  actual: readonly TranscriptWord[],
  reference: readonly TranscriptWord[],
): number {
  if (actual.length === 0 || actual.length !== reference.length) {
    throw new AsrError(
      "INVALID_AUDIO_INPUT",
      `Word count mismatch for MAE: actual=${actual.length}, reference=${reference.length}.`,
    );
  }
  let totalAbsErrMs = 0;
  for (let i = 0; i < actual.length; i += 1) {
    const a = actual[i];
    const r = reference[i];
    if (a === undefined || r === undefined) {
      continue;
    }
    const startErrMs = (Math.abs(a.startFlicks - r.startFlicks) / FLICKS_PER_SECOND) * 1_000;
    const endErrMs = (Math.abs(a.endFlicks - r.endFlicks) / FLICKS_PER_SECOND) * 1_000;
    totalAbsErrMs += startErrMs + endErrMs;
  }
  return totalAbsErrMs / (actual.length * 2);
}
