import { describe, expect, it } from "vitest";
import { AudioDecodeError } from "../../src/audio/dsp/types";
import { runAudioPass1, streamMasteredAudioPass2 } from "../../src/export/audio-master";
import {
  DEFAULT_SAMPLE_RATE_HZ,
  ExportError,
  type IExportAudioSource,
  type StereoPcmChunk,
} from "../../src/export/types";

function fillSineSlice(
  left: Float32Array,
  right: Float32Array,
  offset: number,
  amp: number,
  omega: number,
  crestImpulse: boolean,
): void {
  for (let i = 0; i < left.length; i += 1) {
    const idx = offset + i;
    const base = amp * Math.sin(omega * idx);
    const s = crestImpulse && idx % 12_000 === 600 ? 0.794 : base;
    left[i] = s;
    right[i] = s;
  }
}

function makeSineSource(opts: {
  readonly sampleRateHz?: number;
  readonly durationSec: number;
  readonly dbfs: number;
  readonly chunkFrames?: number;
  readonly freqHz?: number;
  readonly dropPass2Frames?: number;
  readonly failOnPass?: 1 | 2;
  readonly crestImpulse?: boolean;
}): IExportAudioSource {
  const sampleRateHz = opts.sampleRateHz ?? DEFAULT_SAMPLE_RATE_HZ;
  const totalFrames = Math.round(sampleRateHz * opts.durationSec);
  const chunkFrames = opts.chunkFrames ?? 4_800;
  const amp = opts.dbfs === Number.NEGATIVE_INFINITY ? 0 : 10 ** (opts.dbfs / 20);
  const omega = (2 * Math.PI * (opts.freqHz ?? 997)) / sampleRateHz;
  let passCount = 0;

  return {
    sampleRateHz,
    async *openPass(signal): AsyncIterable<StereoPcmChunk> {
      passCount += 1;
      if (opts.failOnPass === passCount) {
        throw new AudioDecodeError("stem_a", 0, "simulated decode failure");
      }
      const drop = passCount === 2 ? (opts.dropPass2Frames ?? 0) : 0;
      const limit = Math.max(0, totalFrames - drop);
      for (let offset = 0; offset < limit; offset += chunkFrames) {
        if (signal?.aborted) throw new ExportError("EXPORT_ABORTED", "aborted");
        const count = Math.min(chunkFrames, limit - offset);
        const left = new Float32Array(count);
        const right = new Float32Array(count);
        fillSineSlice(left, right, offset, amp, omega, Boolean(opts.crestImpulse));
        yield { left, right, frameCount: count, startFrame: offset, sampleRateHz };
      }
    },
  };
}

describe("Streaming 2-pass Eq. (5) audio mastering", () => {
  it("normalizes -20 LUFS program audio to -14.0 +- 0.5 LUFS and <= -1.0 dBTP with exact frame count", async () => {
    const src = makeSineSource({ durationSec: 3, dbfs: -20.0, chunkFrames: 4_800 });
    const pass1 = await runAudioPass1(src);
    expect(pass1.plan.normalizationSkipped).toBe(false);

    const pass2 = streamMasteredAudioPass2(src, pass1);
    let emitted = 0;
    for await (const chunk of pass2.chunks) {
      emitted += chunk.frameCount;
    }
    const report = pass2.getReport();
    expect(emitted).toBe(3 * DEFAULT_SAMPLE_RATE_HZ);
    expect(report.totalFrames).toBe(3 * DEFAULT_SAMPLE_RATE_HZ);
    expect(report.outputLufs).not.toBeNull();
    expect(report.outputLufs ?? 0).toBeGreaterThanOrEqual(-14.5);
    expect(report.outputLufs ?? 0).toBeLessThanOrEqual(-13.5);
    expect(report.outputTruePeakDbtp).toBeLessThanOrEqual(-1.0);
  });

  it("skips normalization on all-silence streams without NaN", async () => {
    const src = makeSineSource({ durationSec: 2, dbfs: Number.NEGATIVE_INFINITY });
    const pass1 = await runAudioPass1(src);
    const pass2 = streamMasteredAudioPass2(src, pass1);
    let emitted = 0;
    for await (const chunk of pass2.chunks) emitted += chunk.frameCount;
    const report = pass2.getReport();
    expect(emitted).toBe(2 * DEFAULT_SAMPLE_RATE_HZ);
    expect(report.normalizationSkipped).toBe(true);
    expect(report.makeupGainDb).toBe(0);
    expect(report.outputTruePeakDbtp).toBe(Number.NEGATIVE_INFINITY);
  });

  it("caps makeup gain on high-crest-factor audio to prevent >3 dB transient crushing", async () => {
    const src = makeSineSource({ durationSec: 3, dbfs: -26.0, crestImpulse: true });
    const pass1 = await runAudioPass1(src);
    expect(pass1.plan.peakCapped).toBe(true);
    expect(pass1.plan.makeupGainDb).toBeLessThanOrEqual(4.5);

    const pass2 = streamMasteredAudioPass2(src, pass1);
    for await (const _chunk of pass2.chunks) {
      // Drain Pass 2
    }
    const report = pass2.getReport();
    expect(report.peakCapped).toBe(true);
    expect(report.outputTruePeakDbtp).toBeLessThanOrEqual(-1.0);
    expect(report.maxLimiterReductionDb).toBeLessThanOrEqual(3.01);
  });

  it("fails loudly on Pass 2 frame-count mismatch and AudioDecodeError in either pass", async () => {
    const mismatchSrc = makeSineSource({ durationSec: 1, dbfs: -18, dropPass2Frames: 128 });
    const p1 = await runAudioPass1(mismatchSrc);
    const p2 = streamMasteredAudioPass2(mismatchSrc, p1);
    await expect(async () => {
      for await (const _c of p2.chunks) {
        // Drain
      }
    }).rejects.toMatchObject({ code: "AUDIO_PASS_MISMATCH" });

    const fail1 = makeSineSource({ durationSec: 1, dbfs: -18, failOnPass: 1 });
    await expect(runAudioPass1(fail1)).rejects.toBeInstanceOf(AudioDecodeError);

    const fail2 = makeSineSource({ durationSec: 1, dbfs: -18, failOnPass: 2 });
    const p1Ok = await runAudioPass1(fail2);
    const p2Fail = streamMasteredAudioPass2(fail2, p1Ok);
    await expect(async () => {
      for await (const _c of p2Fail.chunks) {
        // Drain
      }
    }).rejects.toBeInstanceOf(AudioDecodeError);
  });
});
