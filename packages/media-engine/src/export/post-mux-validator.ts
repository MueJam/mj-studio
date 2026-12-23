import { ALL_FORMATS, BlobSource, Input, type VideoSample, VideoSampleSink } from "mediabunny";
import {
  DEFAULT_POST_MUX_DURATION_TOLERANCE_FRAMES,
  ExportError,
  type IPostMuxValidator,
  type PostMuxExpectation,
  type PostMuxValidationResult,
  type ProbedExportContainer,
} from "./types";

const MAX_LUMA_SAMPLES_PER_FRAME = 16_384;

/**
 * One-pass Welford variance over normalized `[0.0, 1.0]` luma samples (`u8` divided by `255.0`),
 * matching Rust `T-008` `crates/muejam-kernel/src/verifier/metrics.rs` exactly.
 */
export function computeNormalizedLumaVariance(samples: Float32Array | Uint8Array): number | null {
  if (samples.length === 0) {
    return null;
  }
  const isU8 = samples instanceof Uint8Array;
  const cap = Math.min(samples.length, MAX_LUMA_SAMPLES_PER_FRAME);
  let mean = 0;
  let m2 = 0;
  for (let i = 0; i < cap; i += 1) {
    const raw = samples[i] ?? 0;
    if (!Number.isFinite(raw)) {
      return null;
    }
    const x = isU8 ? raw / 255.0 : raw;
    const n = i + 1;
    const delta = x - mean;
    mean += delta / n;
    m2 += delta * (x - mean);
  }
  return m2 / cap;
}

function validateContainerHeader(
  report: ProbedExportContainer,
  expected: PostMuxExpectation,
): void {
  if (!Number.isFinite(report.byteLength) || report.byteLength <= 0) {
    throw new ExportError("POST_MUX_VALIDATION_FAILED", "Exported container is empty (0 bytes).");
  }
  if (!report.hasVideoTrack) {
    throw new ExportError("POST_MUX_VALIDATION_FAILED", "Exported container lacks a video track.");
  }
  if (expected.hasAudio && !report.hasAudioTrack) {
    throw new ExportError("POST_MUX_VALIDATION_FAILED", "Exported container lacks an audio track.");
  }
  if (report.widthPx !== expected.widthPx || report.heightPx !== expected.heightPx) {
    throw new ExportError(
      "POST_MUX_VALIDATION_FAILED",
      `Exported dimensions (${report.widthPx}x${report.heightPx}) != expected (${expected.widthPx}x${expected.heightPx}).`,
    );
  }
  const maxDriftSec = DEFAULT_POST_MUX_DURATION_TOLERANCE_FRAMES / Math.max(1, expected.fps);
  if (
    !Number.isFinite(report.durationSec) ||
    Math.abs(report.durationSec - expected.durationSec) > maxDriftSec
  ) {
    throw new ExportError(
      "POST_MUX_VALIDATION_FAILED",
      `Exported duration (${report.durationSec.toFixed(3)} s) drifted beyond +-2 frames from ${expected.durationSec.toFixed(3)} s.`,
    );
  }
}

/** Validates container structure, track presence, duration bounds, and frame luma variance. */
export function validatePostMuxStructure(
  report: ProbedExportContainer,
  expected: PostMuxExpectation,
  requireNonBlankLuma: boolean,
  minLumaVariance: number,
): PostMuxValidationResult {
  validateContainerHeader(report, expected);
  if (requireNonBlankLuma) {
    if (report.lumaVariances.length === 0) {
      throw new ExportError(
        "POST_MUX_VALIDATION_FAILED",
        "No decoded luma samples available for post-mux blank-frame verification.",
      );
    }
    for (let i = 0; i < report.lumaVariances.length; i += 1) {
      const variance = report.lumaVariances[i] ?? 0;
      if (!Number.isFinite(variance) || variance < minLumaVariance) {
        throw new ExportError(
          "BLANK_EXPORT_LUMA",
          `Sampled export frame #${i} is blank (variance=${variance} < ${minLumaVariance}).`,
        );
      }
    }
  }
  return {
    valid: true,
    byteLength: report.byteLength,
    durationSec: report.durationSec,
    lumaVariances: report.lumaVariances,
  };
}

async function computeSampleLumaVariance(sample: VideoSample): Promise<number | null> {
  const byteSize = sample.allocationSize({ format: "RGBA" });
  const rgba = new Uint8Array(byteSize);
  await sample.copyTo(rgba, { format: "RGBA" });
  const pixelCount = Math.floor(rgba.byteLength / 4);
  if (pixelCount === 0) return null;
  const stride = Math.max(1, Math.floor(pixelCount / MAX_LUMA_SAMPLES_PER_FRAME));
  const outCount = Math.min(MAX_LUMA_SAMPLES_PER_FRAME, Math.ceil(pixelCount / stride));
  const luma = new Float32Array(outCount);
  let outIdx = 0;
  for (let p = 0; p < pixelCount && outIdx < outCount; p += stride) {
    const base = p * 4;
    const r = rgba[base] ?? 0;
    const g = rgba[base + 1] ?? 0;
    const b = rgba[base + 2] ?? 0;
    luma[outIdx] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0;
    outIdx += 1;
  }
  return computeNormalizedLumaVariance(luma.subarray(0, outIdx));
}

async function sampleThreeLumaVariances(
  sink: VideoSampleSink,
  durationSec: number,
): Promise<number[]> {
  const timestamps =
    durationSec > 0 ? [0, Math.max(0, durationSec * 0.5), Math.max(0, durationSec - 0.05)] : [0];
  const variances: number[] = [];
  for (const ts of timestamps) {
    const sample = await sink.getSample(ts);
    if (sample === null) continue;
    try {
      const v = await computeSampleLumaVariance(sample);
      if (v !== null) variances.push(v);
    } finally {
      sample.close();
    }
  }
  return variances;
}

/** Production Mediabunny post-mux validator (reads trailing-`moov` MP4 & WebM blobs cleanly). */
export function createMediabunnyPostMuxValidator(): IPostMuxValidator {
  return {
    async validate({ blob, expected, requireNonBlankLuma, minLumaVariance }) {
      const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      try {
        const videoTrack = await input.getPrimaryVideoTrack();
        const audioTrack = await input.getPrimaryAudioTrack();
        const durationSec = await input.computeDuration();
        const widthPx = videoTrack?.displayWidth ?? 0;
        const heightPx = videoTrack?.displayHeight ?? 0;
        const lumaVariances =
          videoTrack !== null && requireNonBlankLuma
            ? await sampleThreeLumaVariances(new VideoSampleSink(videoTrack), durationSec)
            : [];
        return validatePostMuxStructure(
          {
            byteLength: blob.size,
            hasVideoTrack: videoTrack !== null,
            hasAudioTrack: audioTrack !== null,
            widthPx,
            heightPx,
            durationSec,
            lumaVariances,
          },
          expected,
          requireNonBlankLuma,
          minLumaVariance,
        );
      } finally {
        input.dispose();
      }
    },
  };
}
