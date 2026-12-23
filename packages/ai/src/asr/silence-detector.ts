import {
  type NonNegativeFlicks,
  nonNegativeFlicks,
  type SilenceSpan,
  secondsToFlicks,
} from "@muejam/sdk";
import {
  ASR_SAMPLE_RATE_HZ,
  AsrError,
  DEFAULT_SILENCE_MIN_DURATION_MS,
  DEFAULT_SILENCE_THRESHOLD_DB,
  MAX_SILENCE_PEAK_DB,
  MAX_SILENCE_SPANS,
  MIN_SILENCE_PEAK_DB,
} from "./types";

const HOP_SAMPLES_20MS = (ASR_SAMPLE_RATE_HZ * 20) / 1_000;

/** Configuration for `StreamingSilenceDetector`. */
export interface SilenceDetectorConfig {
  readonly thresholdDb?: number;
  readonly minDurationMs?: number;
}

function clampPeakDb(linearPeak: number): number {
  if (linearPeak <= 0 || !Number.isFinite(linearPeak)) {
    return MIN_SILENCE_PEAK_DB;
  }
  return Math.min(MAX_SILENCE_PEAK_DB, Math.max(MIN_SILENCE_PEAK_DB, 20 * Math.log10(linearPeak)));
}

function sampleOffsetToFlicks(sampleOffset: number): NonNegativeFlicks {
  return nonNegativeFlicks(Math.max(0, Number(secondsToFlicks(sampleOffset / ASR_SAMPLE_RATE_HZ))));
}

/**
 * Streaming `20 ms`-hop silence detector operating strictly on non-overlapping core slices.
 * Always clamps `peakDb >= -120.0 dBFS` so JSON/Zod serialization never emits `-Infinity`.
 */
export class StreamingSilenceDetector {
  private readonly thresholdDb: number;
  private readonly minDurationSamples: number;
  private readonly spans: SilenceSpan[] = [];
  private processedSamples = 0;
  private hopSquareSum = 0;
  private hopPeakAbs = 0;
  private hopFilled = 0;
  private inSilence = false;
  private silenceStartSample = 0;
  private silencePeakDb = MIN_SILENCE_PEAK_DB;

  public constructor(config: SilenceDetectorConfig = {}) {
    this.thresholdDb = config.thresholdDb ?? DEFAULT_SILENCE_THRESHOLD_DB;
    const minDurationMs = config.minDurationMs ?? DEFAULT_SILENCE_MIN_DURATION_MS;
    if (!Number.isFinite(this.thresholdDb) || this.thresholdDb < MIN_SILENCE_PEAK_DB) {
      throw new AsrError("INVALID_AUDIO_INPUT", `Invalid silence thresholdDb: ${this.thresholdDb}`);
    }
    if (!Number.isFinite(minDurationMs) || minDurationMs <= 0) {
      throw new AsrError("INVALID_AUDIO_INPUT", `Invalid silence minDurationMs: ${minDurationMs}`);
    }
    this.minDurationSamples = Math.round((minDurationMs * ASR_SAMPLE_RATE_HZ) / 1_000);
  }

  /**
   * Feed strictly the non-overlapping core slice `[coreStartSample, coreEndSample)`
   * of a `16 kHz` mono PCM window.
   */
  public feedCoreSlice(coreSlice16kHz: Float32Array): void {
    for (let i = 0; i < coreSlice16kHz.length; i += 1) {
      const sample = coreSlice16kHz[i] ?? 0;
      const abs = Math.abs(sample);
      this.hopSquareSum += sample * sample;
      if (abs > this.hopPeakAbs) {
        this.hopPeakAbs = abs;
      }
      this.hopFilled += 1;
      if (this.hopFilled === HOP_SAMPLES_20MS) {
        this.flushHop(this.processedSamples, this.processedSamples + HOP_SAMPLES_20MS);
        this.processedSamples += HOP_SAMPLES_20MS;
      }
    }
  }

  /** Flush partial trailing hop and close any open silence run at `totalDurationFlicks`. */
  public finalize(totalDurationFlicks: NonNegativeFlicks): readonly SilenceSpan[] {
    if (this.hopFilled > 0) {
      const hopStart = this.processedSamples;
      const hopEnd = this.processedSamples + this.hopFilled;
      this.flushHop(hopStart, hopEnd);
      this.processedSamples = hopEnd;
    }
    if (this.inSilence) {
      this.commitSpan(this.silenceStartSample, totalDurationFlicks);
      this.inSilence = false;
    }
    return this.spans.slice();
  }

  private flushHop(hopStartSample: number, hopEndSample: number): void {
    const rms = Math.sqrt(this.hopSquareSum / this.hopFilled);
    const rmsDb = clampPeakDb(rms);
    const hopPeakDb = clampPeakDb(this.hopPeakAbs);
    this.hopSquareSum = 0;
    this.hopPeakAbs = 0;
    this.hopFilled = 0;

    if (rmsDb <= this.thresholdDb) {
      if (!this.inSilence) {
        this.inSilence = true;
        this.silenceStartSample = hopStartSample;
        this.silencePeakDb = hopPeakDb;
      } else if (hopPeakDb > this.silencePeakDb) {
        this.silencePeakDb = hopPeakDb;
      }
      return;
    }
    if (this.inSilence) {
      this.commitSpan(this.silenceStartSample, sampleOffsetToFlicks(hopStartSample));
      this.inSilence = false;
    }
    void hopEndSample;
  }

  private commitSpan(startSample: number, endFlicks: NonNegativeFlicks): void {
    const startFlicks = sampleOffsetToFlicks(startSample);
    const minDurationFlicks = sampleOffsetToFlicks(this.minDurationSamples);
    if (endFlicks <= startFlicks || endFlicks - startFlicks < minDurationFlicks) {
      return;
    }
    if (this.spans.length >= MAX_SILENCE_SPANS) {
      throw new AsrError("LIMIT_EXCEEDED", `Silence span count exceeded ${MAX_SILENCE_SPANS}.`);
    }
    this.spans.push({
      startFlicks,
      endFlicks,
      peakDb: Math.max(MIN_SILENCE_PEAK_DB, this.silencePeakDb),
    });
  }
}
