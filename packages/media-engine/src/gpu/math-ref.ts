import {
  COLOR_MODE_HLG,
  COLOR_MODE_LINEAR_BT2020,
  COLOR_MODE_PQ,
  COLOR_MODE_SDR,
  type Eq2TransformInput,
  type HdrColorSpec,
  TEXTURE_ROW_ALIGNMENT_BYTES,
  TONE_MAPPER_ACES,
  TONE_MAPPER_HABLE,
} from "./types";

export { computeJfaPlusOneSdfCpu, computeJfaPlusOneSteps } from "./jfa-cpu-ref";

const PQ_M1 = 2610 / 16384;
const PQ_M2 = (2523 / 4096) * 128;
const PQ_C1 = 3424 / 4096;
const PQ_C2 = (2413 / 4096) * 32;
const PQ_C3 = (2392 / 4096) * 32;
const HLG_A = 0.17883277;
const HLG_B = 1 - 4 * HLG_A;
const HLG_C = 0.5 - HLG_A * Math.log(4 * HLG_A);
const PQ_DIFFUSE_SCALE = 10_000 / 203;

function cleanZero(v: number): number {
  return v === 0 ? 0 : v;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function computeFitScale(
  canvasW: number,
  canvasH: number,
  masterW: number,
  masterH: number,
  fitMode: Eq2TransformInput["fitMode"],
): number {
  if (fitMode === "native") return 1;
  const sx = canvasW / masterW;
  const sy = canvasH / masterH;
  return fitMode === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
}

/**
 * Zero-allocation Eq. (2) evaluation writing `3 x vec4<f32>` column-major padded WGSL layout
 * into `target` (matches `crates/muejam-kernel/src/spatial/matrix.rs`).
 */
export function computeEq2UnitQuadToNdcInto(
  target: Float32Array,
  canvasWidthPx: number,
  canvasHeightPx: number,
  transform: Eq2TransformInput,
): Float32Array {
  const fit = computeFitScale(
    canvasWidthPx,
    canvasHeightPx,
    transform.masterWidthPx,
    transform.masterHeightPx,
    transform.fitMode,
  );
  const w0 = fit * transform.masterWidthPx;
  const h0 = fit * transform.masterHeightPx;
  const cos = Math.cos(transform.rotationRad);
  const sin = Math.sin(transform.rotationRad);
  const m00 = cos * transform.scaleX;
  const m01 = -sin * transform.scaleY;
  const m10 = sin * transform.scaleX;
  const m11 = cos * transform.scaleY;
  const ax = transform.anchorXNorm * w0;
  const ay = transform.anchorYNorm * h0;
  const tx = transform.positionXNorm * canvasWidthPx - m00 * ax - m01 * ay;
  const ty = transform.positionYNorm * canvasHeightPx - m10 * ax - m11 * ay;

  const u00 = m00 * w0;
  const u01 = m01 * h0;
  const u10 = m10 * w0;
  const u11 = m11 * h0;
  const nx = 2 / canvasWidthPx;
  const ny = -2 / canvasHeightPx;
  target[0] = cleanZero(nx * u00);
  target[1] = cleanZero(ny * u10);
  target[2] = 0;
  target[3] = 0;
  target[4] = cleanZero(nx * u01);
  target[5] = cleanZero(ny * u11);
  target[6] = 0;
  target[7] = 0;
  target[8] = cleanZero(nx * tx - 1);
  target[9] = cleanZero(ny * ty + 1);
  target[10] = 1;
  target[11] = 0;
  return target;
}

/**
 * Exact pure-TS Eq. (2) evaluation matching `crates/muejam-kernel/src/spatial/matrix.rs`
 * (`3 x vec4<f32>` column-major padded WGSL layout).
 */
export function computeEq2UnitQuadToNdc(
  canvasWidthPx: number,
  canvasHeightPx: number,
  transform: Eq2TransformInput,
): Float32Array {
  return computeEq2UnitQuadToNdcInto(
    new Float32Array(12),
    canvasWidthPx,
    canvasHeightPx,
    transform,
  );
}

/** Returns `true` if the NDC-transformed unit quad overlaps WebGPU clip box `[-1, 1]^2`. */
export function isUnitQuadVisibleOnCanvas(unitQuadToNdc: ArrayLike<number>): boolean {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const m00 = unitQuadToNdc[0] ?? 0;
  const m10 = unitQuadToNdc[1] ?? 0;
  const m01 = unitQuadToNdc[4] ?? 0;
  const m11 = unitQuadToNdc[5] ?? 0;
  const m02 = unitQuadToNdc[8] ?? 0;
  const m12 = unitQuadToNdc[9] ?? 0;
  for (const [u, v] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const) {
    const x = m00 * u + m01 * v + m02;
    const y = m10 * u + m11 * v + m12;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return maxX >= -1 && minX <= 1 && maxY >= -1 && minY <= 1;
}

/** Maps HDR transfer specification + global toggle to the numeric WGSL `colorMode`. */
export function resolveColorMode(color: HdrColorSpec | undefined, hdrEnabled: boolean): number {
  if (!hdrEnabled || color === undefined || color.transfer === "sdr") {
    return COLOR_MODE_SDR;
  }
  if (color.transfer === "pq") return COLOR_MODE_PQ;
  if (color.transfer === "hlg") return COLOR_MODE_HLG;
  return COLOR_MODE_LINEAR_BT2020;
}

/** Packs 20 floats into `target` starting at `offset` (zero allocation). */
export function packLayerUniformInto(
  target: Float32Array,
  offset: number,
  mat: ArrayLike<number>,
  opacity: number,
  colorMode: number,
  toneMapperKind: HdrColorSpec["toneMapper"],
  hasMask: boolean,
  exposureScale: number,
  encodeTargetSrgb: boolean,
  isPremultiplied: boolean,
): void {
  for (let i = 0; i < 12; i += 1) {
    target[offset + i] = mat[i] ?? 0;
  }
  target[offset + 12] = clamp01(opacity);
  target[offset + 13] = colorMode;
  target[offset + 14] = toneMapperKind === "hable" ? TONE_MAPPER_HABLE : TONE_MAPPER_ACES;
  target[offset + 15] = hasMask ? 1 : 0;
  target[offset + 16] = Math.max(0, exposureScale);
  target[offset + 17] = encodeTargetSrgb ? 1 : 0;
  target[offset + 18] = isPremultiplied ? 1 : 0;
  target[offset + 19] = 0;
}

export function decodeSrgbToLinear(c: number): number {
  const v = clamp01(c);
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function encodeLinearToSrgb(c: number): number {
  const v = clamp01(c);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}

export function decodePqEotf(e: number): number {
  const p = clamp01(e) ** (1 / PQ_M2);
  const num = Math.max(p - PQ_C1, 0);
  const den = Math.max(PQ_C2 - PQ_C3 * p, 1e-6);
  return (num / den) ** (1 / PQ_M1) * PQ_DIFFUSE_SCALE;
}

export function decodeHlgEotf(e: number): number {
  const v = clamp01(e);
  const scene = v <= 0.5 ? (v * v) / 3 : (Math.exp((v - HLG_C) / HLG_A) + HLG_B) / 12;
  return Math.max(scene, 0) ** 1.2;
}

export function bt2020ToRec709(r: number, g: number, b: number): [number, number, number] {
  return [
    Math.max(0, 1.660491 * r - 0.587641 * g - 0.07285 * b),
    Math.max(0, -0.12455 * r + 1.1329 * g - 0.008349 * b),
    Math.max(0, -0.018151 * r - 0.100579 * g + 1.11873 * b),
  ];
}

export function toneMapAces(x: number): number {
  const v = Math.max(0, x);
  return clamp01((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14));
}

function hablePartial(x: number): number {
  return (x * (0.15 * x + 0.05) + 0.004) / (x * (0.15 * x + 0.5) + 0.06) - 0.004 / 0.06;
}

export function toneMapHable(x: number): number {
  const v = Math.max(0, x);
  return clamp01(hablePartial(v * 2) / hablePartial(11.2));
}

function selectEotf(colorMode: number): (v: number) => number {
  if (colorMode === COLOR_MODE_PQ) return decodePqEotf;
  if (colorMode === COLOR_MODE_HLG) return decodeHlgEotf;
  return (v: number) => Math.max(0, v);
}

/** CPU mirror of `LAYER_COMPOSITE_WGSL` verifying zero double-gamma and premultiply safety. */
export function evalLayerColorCpu(
  rIn: number,
  gIn: number,
  bIn: number,
  alpha: number,
  colorMode: number,
  toneMapper: number,
  exposure: number,
  encodeTargetSrgb: 0 | 1,
  isPremultiplied: boolean,
): [number, number, number, number] {
  const invA = isPremultiplied && alpha > 1e-6 ? 1 / alpha : 1;
  const r = rIn * invA;
  const g = gIn * invA;
  const b = bIn * invA;
  if (colorMode === COLOR_MODE_SDR) {
    const out =
      encodeTargetSrgb === 1
        ? [r, g, b]
        : [decodeSrgbToLinear(r), decodeSrgbToLinear(g), decodeSrgbToLinear(b)];
    return [(out[0] ?? 0) * alpha, (out[1] ?? 0) * alpha, (out[2] ?? 0) * alpha, alpha];
  }
  const eotf = selectEotf(colorMode);
  const [r7, g7, b7] = bt2020ToRec709(eotf(r), eotf(g), eotf(b));
  const map = toneMapper === TONE_MAPPER_HABLE ? toneMapHable : toneMapAces;
  const post = encodeTargetSrgb === 1 ? encodeLinearToSrgb : (v: number) => v;
  return [
    post(map(r7 * exposure)) * alpha,
    post(map(g7 * exposure)) * alpha,
    post(map(b7 * exposure)) * alpha,
    alpha,
  ];
}

/** CPU mirror of `CAPTION_MTSDF_WGSL` fill (`median3`) and clamped `msd.a` outline. */
export function evalMtsdfFillAndOutline(
  r: number,
  g: number,
  b: number,
  a: number,
  screenPxRange: number,
  outlineWidthPx: number,
): {
  readonly fillAlpha: number;
  readonly outlineAlpha: number;
  readonly effectiveOutlinePx: number;
} {
  const spr = Math.max(screenPxRange, 1e-4);
  const fillSd = Math.max(Math.min(r, g), Math.min(Math.max(r, g), b));
  const fillAlpha = clamp01(spr * (fillSd - 0.5) + 0.5);
  if (outlineWidthPx <= 0 || spr < 1) {
    return { fillAlpha, outlineAlpha: 0, effectiveOutlinePx: 0 };
  }
  const effectiveOutlinePx = Math.min(outlineWidthPx, Math.max(0, 0.5 * spr - 0.5));
  const outlineAlpha = clamp01(spr * (a - 0.5) + effectiveOutlinePx + 0.5);
  return { fillAlpha, outlineAlpha, effectiveOutlinePx };
}

/** Pads RGBA8 rows to `256`-byte alignment required by `queue.writeTexture` when `height > 1`. */
export function padRgbaRowsTo256(
  srcRgba: Uint8Array,
  widthPx: number,
  heightPx: number,
  scratch?: Uint8Array,
): { readonly data: Uint8Array; readonly bytesPerRow: number } {
  const rowBytes = widthPx * 4;
  if (heightPx <= 1 || rowBytes % TEXTURE_ROW_ALIGNMENT_BYTES === 0) {
    return { data: srcRgba, bytesPerRow: rowBytes };
  }
  const bytesPerRow =
    Math.ceil(rowBytes / TEXTURE_ROW_ALIGNMENT_BYTES) * TEXTURE_ROW_ALIGNMENT_BYTES;
  const totalBytes = bytesPerRow * heightPx;
  const dst =
    scratch !== undefined && scratch.byteLength >= totalBytes
      ? scratch.subarray(0, totalBytes)
      : new Uint8Array(totalBytes);
  dst.fill(0);
  for (let y = 0; y < heightPx; y += 1) {
    const srcStart = y * rowBytes;
    dst.set(srcRgba.subarray(srcStart, srcStart + rowBytes), y * bytesPerRow);
  }
  return { data: dst, bytesPerRow };
}
