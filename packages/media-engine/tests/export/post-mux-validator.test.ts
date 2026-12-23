import { describe, expect, it } from "vitest";
import {
  computeNormalizedLumaVariance,
  validatePostMuxStructure,
} from "../../src/export/post-mux-validator";
import { DEFAULT_MIN_LUMA_VARIANCE } from "../../src/export/types";

describe("Post-mux container & normalized Welford luma variance validator", () => {
  it("normalizes u8 and f32 luma variance identically to match T-008 Rust verifier", () => {
    const u8Checker = new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255]);
    const f32Checker = new Float32Array([0, 1, 0, 1, 0, 1, 0, 1]);
    expect(computeNormalizedLumaVariance(u8Checker)).toBeCloseTo(0.25, 6);
    expect(computeNormalizedLumaVariance(f32Checker)).toBeCloseTo(0.25, 6);

    const solidU8 = new Uint8Array(64).fill(16);
    expect(computeNormalizedLumaVariance(solidU8)).toBe(0);
    expect(computeNormalizedLumaVariance(new Float32Array([]))).toBeNull();
    expect(computeNormalizedLumaVariance(new Float32Array([0.1, Number.NaN]))).toBeNull();
  });

  it("rejects empty containers, missing tracks, dimension mismatches, duration drift, and blank luma", () => {
    const expected = {
      widthPx: 1920,
      heightPx: 1080,
      fps: 30,
      durationSec: 10,
      hasAudio: true,
    };
    const good = {
      byteLength: 500_000,
      hasVideoTrack: true,
      hasAudioTrack: true,
      widthPx: 1920,
      heightPx: 1080,
      durationSec: 10.02,
      lumaVariances: [0.05, 0.08, 0.04],
    };

    expect(() =>
      validatePostMuxStructure(
        { ...good, byteLength: 0 },
        expected,
        true,
        DEFAULT_MIN_LUMA_VARIANCE,
      ),
    ).toThrow(/empty/i);

    expect(() =>
      validatePostMuxStructure(
        { ...good, hasVideoTrack: false },
        expected,
        true,
        DEFAULT_MIN_LUMA_VARIANCE,
      ),
    ).toThrow(/video track/i);

    expect(() =>
      validatePostMuxStructure(
        { ...good, hasAudioTrack: false },
        expected,
        true,
        DEFAULT_MIN_LUMA_VARIANCE,
      ),
    ).toThrow(/audio track/i);

    expect(() =>
      validatePostMuxStructure(
        { ...good, widthPx: 1280, heightPx: 720 },
        expected,
        true,
        DEFAULT_MIN_LUMA_VARIANCE,
      ),
    ).toThrow(/dimension/i);

    expect(() =>
      validatePostMuxStructure(
        { ...good, durationSec: 10.2 },
        expected,
        true,
        DEFAULT_MIN_LUMA_VARIANCE,
      ),
    ).toThrow(/duration/i);

    expect(() =>
      validatePostMuxStructure(
        { ...good, lumaVariances: [0, 0, 0] },
        expected,
        true,
        DEFAULT_MIN_LUMA_VARIANCE,
      ),
    ).toThrow(/blank/i);

    // Explicit opt-out allows intentional solid-color cards.
    const solidOk = validatePostMuxStructure(
      { ...good, lumaVariances: [0, 0, 0] },
      expected,
      false,
      DEFAULT_MIN_LUMA_VARIANCE,
    );
    expect(solidOk.valid).toBe(true);
  });

  it("passes valid 1080p30 container with textured luma", () => {
    const res = validatePostMuxStructure(
      {
        byteLength: 2_000_000,
        hasVideoTrack: true,
        hasAudioTrack: true,
        widthPx: 1920,
        heightPx: 1080,
        durationSec: 30.0,
        lumaVariances: [0.02, 0.04, 0.03],
      },
      { widthPx: 1920, heightPx: 1080, fps: 30, durationSec: 30, hasAudio: true },
      true,
      DEFAULT_MIN_LUMA_VARIANCE,
    );
    expect(res).toEqual({
      valid: true,
      byteLength: 2_000_000,
      durationSec: 30.0,
      lumaVariances: [0.02, 0.04, 0.03],
    });
  });
});
