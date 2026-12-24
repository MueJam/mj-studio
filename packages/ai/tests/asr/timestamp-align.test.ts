import { nonNegativeFlicks, secondsToFlicks } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { StreamingSilenceDetector } from "../../src/asr/silence-detector";
import {
  alignRawWordsToFlicks,
  computeWordTimestampMaeMs,
  resampleTo16kHzMono,
} from "../../src/asr/timestamp-align";
import {
  ASR_SAMPLE_RATE_HZ,
  AsrError,
  AsrTranscriptDocumentSchema,
  MAX_ASR_WORDS,
  MAX_SILENCE_PEAK_DB,
  MAX_WORD_TIMESTAMP_MAE_MS,
  MIN_SILENCE_PEAK_DB,
  type RawAsrWord,
  SilenceSpanSchema,
} from "../../src/asr/types";

function makeSine(freqHz: number, sampleRateHz: number, durationSec: number): Float32Array {
  const len = Math.round(sampleRateHz * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRateHz);
  }
  return out;
}

function rms(samples: Float32Array, start: number, end: number): number {
  let sumSq = 0;
  for (let i = start; i < end; i += 1) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / Math.max(1, end - start));
}

describe("resampleTo16kHzMono", () => {
  it("bypasses resampling cleanly at 16 kHz", () => {
    const pcm = makeSine(440, 16_000, 0.1);
    const out = resampleTo16kHzMono(pcm, 16_000);
    expect(out.length).toBe(pcm.length);
    expect(out).not.toBe(pcm);
    expect(out[100]).toBeCloseTo(pcm[100] ?? 0, 6);
  });

  it("attenuates above-Nyquist tones when downsampling 48 kHz -> 16 kHz", () => {
    const highTone = makeSine(12_000, 48_000, 0.1);
    const speechTone = makeSine(1_000, 48_000, 0.1);
    const downHigh = resampleTo16kHzMono(highTone, 48_000);
    const downSpeech = resampleTo16kHzMono(speechTone, 48_000);
    expect(downHigh.length).toBe(1_600);
    // Skip filter edge samples; 12 kHz must be strongly attenuated vs 1 kHz speech.
    expect(rms(downHigh, 100, 1_500)).toBeLessThan(0.15);
    expect(rms(downSpeech, 100, 1_500)).toBeGreaterThan(0.6);
  });

  it("rejects out-of-range sample rates and non-finite PCM", () => {
    expect(() => resampleTo16kHzMono(new Float32Array(16), 4_000)).toThrowError(AsrError);
    expect(() => resampleTo16kHzMono(new Float32Array(16), 384_000)).toThrowError(AsrError);
    const bad = new Float32Array([0, Number.NaN, 0]);
    expect(() => resampleTo16kHzMono(bad, 16_000)).toThrowError(AsrError);
  });
});

function assertMonotonicWords(
  words: readonly { readonly startFlicks: number; readonly endFlicks: number }[],
): void {
  for (let i = 0; i < words.length; i += 1) {
    const curr = words[i];
    const prev = i > 0 ? words[i - 1] : undefined;
    expect(curr).toBeDefined();
    expect((curr?.startFlicks ?? 0) < (curr?.endFlicks ?? 0)).toBe(true);
    if (prev !== undefined && curr !== undefined) {
      expect(curr.startFlicks).toBeGreaterThanOrEqual(prev.endFlicks);
    }
  }
}

describe("alignRawWordsToFlicks", () => {
  it("deduplicates overlapping windows by midpoint and stays within MAE <= 40 ms", () => {
    const total = nonNegativeFlicks(Number(secondsToFlicks(40)));
    const w0Raw: RawAsrWord[] = [
      { text: "hello", startSec: 1.0, endSec: 1.4, confidenceNorm: 0.95 },
      { text: "boundary", startSec: 28.8, endSec: 29.2, confidenceNorm: 0.91 },
      { text: "next", startSec: 29.3, endSec: 29.7, confidenceNorm: 0.93 },
    ];
    const w1Raw: RawAsrWord[] = [
      { text: "boundary", startSec: 0.8, endSec: 1.2, confidenceNorm: 0.92 },
      { text: "next", startSec: 1.3, endSec: 1.7, confidenceNorm: 0.94 },
      { text: "end", startSec: 5.0, endSec: 5.4, confidenceNorm: 0.9 },
    ];

    const w0 = alignRawWordsToFlicks({
      rawWords: w0Raw,
      windowStartSec: 0,
      coreStartSec: 0,
      coreEndSec: 29,
      isLastWindow: false,
      totalDurationFlicks: total,
      prevEndFlicks: 0,
      nextWordIndex: 0,
    });
    const prevEnd = w0.at(-1)?.endFlicks ?? 0;
    const w1 = alignRawWordsToFlicks({
      rawWords: w1Raw,
      windowStartSec: 28,
      coreStartSec: 29,
      coreEndSec: 40,
      isLastWindow: true,
      totalDurationFlicks: total,
      prevEndFlicks: prevEnd,
      nextWordIndex: w0.length,
    });

    const combined = [...w0, ...w1];
    expect(combined.map((w) => w.text)).toEqual(["hello", "boundary", "next", "end"]);
    assertMonotonicWords(combined);

    const reference = combined.map((word, idx) =>
      idx === 0
        ? { ...word, startFlicks: nonNegativeFlicks(Number(secondsToFlicks(1.01))) }
        : { ...word },
    );
    expect(computeWordTimestampMaeMs(combined, reference)).toBeLessThanOrEqual(
      MAX_WORD_TIMESTAMP_MAE_MS,
    );
  });

  it("maps window-relative raw seconds to exact Flicks against independent ground truth", () => {
    const total = nonNegativeFlicks(Number(secondsToFlicks(40)));
    const aligned = alignRawWordsToFlicks({
      rawWords: [
        { text: "one", startSec: 0.125, endSec: 0.5, confidenceNorm: 0.9 },
        { text: "two", startSec: 1.25, endSec: 1.75, confidenceNorm: 0.8 },
      ],
      windowStartSec: 2,
      coreStartSec: 2,
      coreEndSec: 32,
      isLastWindow: false,
      totalDurationFlicks: total,
      prevEndFlicks: 0,
      nextWordIndex: 0,
    });
    const reference = [
      {
        wordId: "w_0",
        text: "one",
        startFlicks: nonNegativeFlicks(Number(secondsToFlicks(2.125))),
        endFlicks: nonNegativeFlicks(Number(secondsToFlicks(2.5))),
        confidenceNorm: 0.9,
      },
      {
        wordId: "w_1",
        text: "two",
        startFlicks: nonNegativeFlicks(Number(secondsToFlicks(3.25))),
        endFlicks: nonNegativeFlicks(Number(secondsToFlicks(3.75))),
        confidenceNorm: 0.8,
      },
    ];
    expect(aligned.map((word) => [word.startFlicks, word.endFlicks])).toEqual(
      reference.map((word) => [word.startFlicks, word.endFlicks]),
    );
    expect(computeWordTimestampMaeMs(aligned, reference)).toBeLessThanOrEqual(
      MAX_WORD_TIMESTAMP_MAE_MS,
    );
  });

  it("enforces MAX_ASR_WORDS budget", () => {
    expect(() =>
      alignRawWordsToFlicks({
        rawWords: [
          { text: "a", startSec: 0.1, endSec: 0.2, confidenceNorm: 1 },
          { text: "b", startSec: 0.3, endSec: 0.4, confidenceNorm: 1 },
        ],
        windowStartSec: 0,
        coreStartSec: 0,
        coreEndSec: 1,
        isLastWindow: true,
        totalDurationFlicks: nonNegativeFlicks(Number(secondsToFlicks(1))),
        prevEndFlicks: 0,
        nextWordIndex: MAX_ASR_WORDS - 1,
        remainingBudget: 1,
      }),
    ).toThrowError(AsrError);
  });
});

describe("StreamingSilenceDetector", () => {
  it("clamps digital silence peakDb to -120 dBFS and round-trips through Zod + JSON", () => {
    const detector = new StreamingSilenceDetector({ thresholdDb: -40, minDurationMs: 200 });
    const speech = makeSine(440, ASR_SAMPLE_RATE_HZ, 0.5);
    const silence = new Float32Array(ASR_SAMPLE_RATE_HZ * 1); // 1 s trailing digital silence
    detector.feedCoreSlice(speech);
    detector.feedCoreSlice(silence);
    const totalDurationFlicks = nonNegativeFlicks(Number(secondsToFlicks(1.5)));
    const spans = detector.finalize(totalDurationFlicks);

    expect(spans).toHaveLength(1);
    expect(spans[0]?.peakDb).toBe(MIN_SILENCE_PEAK_DB);
    expect(Number.isFinite(spans[0]?.peakDb)).toBe(true);

    const doc = {
      schemaVersion: 1 as const,
      assetSha256: "a".repeat(64),
      modelId: "parakeet-tdt-0.6b",
      modelVersion: "v1.0.0",
      sampleRateHz: ASR_SAMPLE_RATE_HZ,
      durationFlicks: totalDurationFlicks,
      words: [],
      silences: spans,
    };
    const serialized = JSON.stringify(doc);
    const parsed = AsrTranscriptDocumentSchema.parse(JSON.parse(serialized));
    expect(parsed.silences[0]?.peakDb).toBe(MIN_SILENCE_PEAK_DB);
  });

  it("ignores silences shorter than minDurationMs and flushes trailing EOF silence", () => {
    const detector = new StreamingSilenceDetector({ thresholdDb: -40, minDurationMs: 200 });
    detector.feedCoreSlice(makeSine(440, ASR_SAMPLE_RATE_HZ, 0.2));
    detector.feedCoreSlice(new Float32Array(ASR_SAMPLE_RATE_HZ * 0.1)); // 100 ms (too short)
    detector.feedCoreSlice(makeSine(440, ASR_SAMPLE_RATE_HZ, 0.2));
    detector.feedCoreSlice(new Float32Array(ASR_SAMPLE_RATE_HZ * 0.4)); // 400 ms EOF silence
    const total = nonNegativeFlicks(Number(secondsToFlicks(0.9)));
    const spans = detector.finalize(total);

    expect(spans).toHaveLength(1);
    expect(spans[0]?.endFlicks).toBe(total);
  });

  it("clamps sparse high-amplitude silence-hop peakDb to the schema ceiling", () => {
    const detector = new StreamingSilenceDetector({ thresholdDb: 0, minDurationMs: 20 });
    const hop = new Float32Array(320);
    hop[0] = 17.8; // RMS ~0.995 (-0.04 dB) <= 0 dB threshold; raw peak ~25.0 dB > 24 dB cap.
    detector.feedCoreSlice(hop);
    const total = nonNegativeFlicks(Number(secondsToFlicks(0.02)));
    const spans = detector.finalize(total);
    expect(spans).toHaveLength(1);
    expect(spans[0]?.peakDb).toBe(MAX_SILENCE_PEAK_DB);
    expect(SilenceSpanSchema.safeParse(spans[0]).success).toBe(true);
  });
});
