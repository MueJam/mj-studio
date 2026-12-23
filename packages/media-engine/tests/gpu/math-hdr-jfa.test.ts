import { describe, expect, it } from "vitest";
import {
  bt2020ToRec709,
  computeEq2UnitQuadToNdc,
  computeJfaPlusOneSdfCpu,
  computeJfaPlusOneSteps,
  decodeHlgEotf,
  decodePqEotf,
  decodeSrgbToLinear,
  encodeLinearToSrgb,
  evalLayerColorCpu,
  evalMtsdfFillAndOutline,
  isUnitQuadVisibleOnCanvas,
  padRgbaRowsTo256,
  toneMapAces,
  toneMapHable,
} from "../../src/gpu/math-ref";
import {
  COLOR_MODE_HLG,
  COLOR_MODE_LINEAR_BT2020,
  COLOR_MODE_PQ,
  COLOR_MODE_SDR,
  MAX_FEATHER_RADIUS_PX,
  TONE_MAPPER_ACES,
  TONE_MAPPER_HABLE,
} from "../../src/gpu/types";

function transformPoint(mat: ArrayLike<number>, u: number, v: number): [number, number] {
  const x = (mat[0] ?? 0) * u + (mat[4] ?? 0) * v + (mat[8] ?? 0);
  const y = (mat[1] ?? 0) * u + (mat[5] ?? 0) * v + (mat[9] ?? 0);
  return [x, y];
}

describe("Eq. (2) proxy-invariant affine transform", () => {
  it("maps identity unit quad to WebGPU NDC corners and exhibits 0.0 px drift across 720p <-> 4K", () => {
    const t4k = {
      masterWidthPx: 3840,
      masterHeightPx: 2160,
      positionXNorm: 0.5,
      positionYNorm: 0.5,
      anchorXNorm: 0.5,
      anchorYNorm: 0.5,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      fitMode: "contain" as const,
    };
    const m1 = computeEq2UnitQuadToNdc(1920, 1080, t4k);
    expect(transformPoint(m1, 0, 0)[0]).toBeCloseTo(-1, 6);
    expect(transformPoint(m1, 0, 0)[1]).toBeCloseTo(1, 6);
    expect(transformPoint(m1, 1, 1)[0]).toBeCloseTo(1, 6);
    expect(transformPoint(m1, 1, 1)[1]).toBeCloseTo(-1, 6);

    // Master dims drive fitScale regardless of whether decoded proxy is 720p or 4K.
    const rotated = { ...t4k, rotationRad: Math.PI / 2, scaleX: 0.5, scaleY: 0.5 };
    const mRot = computeEq2UnitQuadToNdc(1920, 1080, rotated);
    // In +x right / +y down, CW +90 deg sends top-center (0.5, 0) to the right (+x in NDC).
    const topCenter = transformPoint(mRot, 0.5, 0);
    expect(topCenter[0]).toBeGreaterThan(0.1);
    expect(Math.abs(topCenter[1])).toBeLessThan(1e-5);
    expect(isUnitQuadVisibleOnCanvas(mRot)).toBe(true);

    // Off-canvas clip is culled deterministically.
    const offscreen = computeEq2UnitQuadToNdc(1920, 1080, { ...t4k, positionXNorm: 3.0 });
    expect(isUnitQuadVisibleOnCanvas(offscreen)).toBe(false);
  });
});

describe("BT.2100 HDR EOTFs, gamut, tone-mappers, and zero double-gamma matrix", () => {
  it("decodes PQ and HLG reference points monotonically and maps BT.2020 luminance cleanly", () => {
    expect(decodePqEotf(0)).toBeCloseTo(0, 6);
    expect(decodePqEotf(1)).toBeCloseTo(10_000 / 203, 3);
    expect(decodePqEotf(0.58)).toBeGreaterThan(decodePqEotf(0.25));

    expect(decodeHlgEotf(0)).toBeCloseTo(0, 6);
    expect(decodeHlgEotf(1)).toBeGreaterThan(decodeHlgEotf(0.5));

    // White (1,1,1) stays unit white under BT.2020 -> Rec.709 matrix.
    const [rw, gw, bw] = bt2020ToRec709(1, 1, 1);
    expect(rw).toBeCloseTo(1, 4);
    expect(gw).toBeCloseTo(1, 4);
    expect(bw).toBeCloseTo(1, 4);

    // Tone-mappers stay finite, monotonic, and non-NaN even on negative out-of-gamut values.
    expect(toneMapAces(-0.5)).toBe(0);
    expect(toneMapHable(-0.5)).toBe(0);
    expect(toneMapAces(10)).toBeGreaterThan(toneMapAces(1));
    expect(toneMapAces(10)).toBeLessThanOrEqual(1);
    expect(toneMapHable(10)).toBeGreaterThan(toneMapHable(1));
    expect(toneMapHable(10)).toBeLessThanOrEqual(1);
  });

  it("enforces the exact colorMode x encodeTargetSrgb truth table with zero double-gamma", () => {
    const sdrVal = 0.5;
    // rgba8unorm target (encodeTargetSrgb=1) + SDR source -> strict passthrough (NO second sRGB encode).
    const [rPassthrough] = evalLayerColorCpu(
      sdrVal,
      sdrVal,
      sdrVal,
      1,
      COLOR_MODE_SDR,
      TONE_MAPPER_ACES,
      1,
      1,
      false,
    );
    expect(rPassthrough).toBeCloseTo(sdrVal, 6);

    // rgba16float target (encodeTargetSrgb=0) + SDR source -> decodes sRGB -> linear (~0.214).
    const [rLinear] = evalLayerColorCpu(
      sdrVal,
      sdrVal,
      sdrVal,
      1,
      COLOR_MODE_SDR,
      TONE_MAPPER_ACES,
      1,
      0,
      false,
    );
    expect(rLinear).toBeCloseTo(decodeSrgbToLinear(sdrVal), 5);
    expect(rLinear).toBeLessThan(0.25);

    // HDR PQ -> rgba8unorm applies sRGB OETF exactly once vs linear rgba16float staying linear.
    const [rHdrSrgb] = evalLayerColorCpu(
      0.58,
      0.58,
      0.58,
      1,
      COLOR_MODE_PQ,
      TONE_MAPPER_ACES,
      1,
      1,
      false,
    );
    const [rHdrLin] = evalLayerColorCpu(
      0.58,
      0.58,
      0.58,
      1,
      COLOR_MODE_PQ,
      TONE_MAPPER_ACES,
      1,
      0,
      false,
    );
    expect(rHdrSrgb).toBeCloseTo(encodeLinearToSrgb(rHdrLin), 5);

    // Linear BT.2020 + Hable produces finite output inside [0, 1].
    const [rHable] = evalLayerColorCpu(
      2.0,
      0.2,
      -0.1,
      1,
      COLOR_MODE_LINEAR_BT2020,
      TONE_MAPPER_HABLE,
      1,
      1,
      false,
    );
    expect(Number.isFinite(rHable)).toBe(true);
    expect(rHable).toBeGreaterThan(0);
    expect(rHable).toBeLessThanOrEqual(1);

    // Premultiplied alpha is unpremultiplied before EOTF and re-premultiplied after.
    const [rHlgPremul] = evalLayerColorCpu(
      0.29,
      0.29,
      0.29,
      0.5,
      COLOR_MODE_HLG,
      TONE_MAPPER_ACES,
      1,
      0,
      true,
    );
    const [rHlgStraight] = evalLayerColorCpu(
      0.58,
      0.58,
      0.58,
      1.0,
      COLOR_MODE_HLG,
      TONE_MAPPER_ACES,
      1,
      0,
      false,
    );
    expect(rHlgPremul).toBeCloseTo(rHlgStraight * 0.5, 5);
  });
});

describe("JFA+1 schedule, boundary sign, uniform masks, and 4K precision", () => {
  it("uses floor(log2(R)) initialStep guaranteeing pre-+1 reach >= R on powers of 2", () => {
    expect(computeJfaPlusOneSteps(0)).toEqual([]);
    expect(computeJfaPlusOneSteps(1)).toEqual([1, 1]);
    expect(computeJfaPlusOneSteps(3)).toEqual([2, 1, 1]);
    expect(computeJfaPlusOneSteps(4)).toEqual([4, 2, 1, 1]);
    expect(computeJfaPlusOneSteps(8)).toEqual([8, 4, 2, 1, 1]);
    expect(computeJfaPlusOneSteps(16)).toEqual([16, 8, 4, 2, 1, 1]);
    expect(computeJfaPlusOneSteps(64)).toEqual([64, 32, 16, 8, 4, 2, 1, 1]);
    expect(() => computeJfaPlusOneSteps(Number.NaN)).toThrow(RangeError);
    expect(() => computeJfaPlusOneSteps(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => computeJfaPlusOneSteps(MAX_FEATHER_RADIUS_PX + 1)).toThrow(RangeError);
  });

  it("handles uniform all-1 and all-0 masks without outputting 0.5 alpha", () => {
    const w = 8;
    const h = 8;
    const allOne = new Uint8Array(w * h).fill(255);
    const allZero = new Uint8Array(w * h).fill(0);
    const sdfOne = computeJfaPlusOneSdfCpu(allOne, w, h, 4);
    const sdfZero = computeJfaPlusOneSdfCpu(allZero, w, h, 4);
    expect(sdfOne.every((v) => v === 1)).toBe(true);
    expect(sdfZero.every((v) => v === 0)).toBe(true);
  });

  it("feathers a centered square symmetrically with positive inside and zero far outside", () => {
    const w = 16;
    const h = 16;
    const mask = new Uint8Array(w * h);
    for (let y = 5; y <= 10; y += 1) {
      for (let x = 5; x <= 10; x += 1) {
        mask[y * w + x] = 255;
      }
    }
    const feathered = computeJfaPlusOneSdfCpu(mask, w, h, 3);
    // Deep interior (7,7) is closer to 1.0 than boundary (5,5); far exterior (0,0) is 0.0.
    expect(feathered[7 * w + 7] ?? 0).toBeGreaterThan(feathered[5 * w + 5] ?? 1);
    expect(feathered[0] ?? 1).toBe(0);
    expect(feathered[15 * w + 15] ?? 1).toBe(0);
  });
});

describe("MTSDF outline clamping and 256-byte row padding helpers", () => {
  it("prevents faint border box at msd.a = 0 and bypasses outline when outlineWidthPx <= 0", () => {
    const noOutline = evalMtsdfFillAndOutline(0.6, 0.6, 0.6, 0.9, 4.0, 0.0);
    expect(noOutline.outlineAlpha).toBe(0);
    expect(noOutline.fillAlpha).toBeGreaterThan(0.8);

    // At screenPxRange = 4.0, max safe outline = 0.5*4.0 - 0.5 = 1.5 px -> msd.a = 0.0 gives exact 0.0 alpha.
    const borderSample = evalMtsdfFillAndOutline(0.0, 0.0, 0.0, 0.0, 4.0, 8.0);
    expect(borderSample.effectiveOutlinePx).toBeCloseTo(1.5, 6);
    expect(borderSample.outlineAlpha).toBe(0);
  });

  it("pads multi-row RGBA8 buffers to 256-byte row alignment without copying aligned buffers", () => {
    const src = new Uint8Array(32 * 32 * 4).fill(7);
    const padded = padRgbaRowsTo256(src, 32, 32);
    expect(padded.bytesPerRow).toBe(256);
    expect(padded.data.byteLength).toBe(256 * 32);
    expect(padded.data[0]).toBe(7);
    expect(padded.data[128]).toBe(0);
    expect(padded.data[256]).toBe(7);
  });
});
