import { MAX_FEATHER_RADIUS_PX } from "./types";

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function isMaskInside(maskAlpha: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  const cx = Math.min(w - 1, Math.max(0, x));
  const cy = Math.min(h - 1, Math.max(0, y));
  return (maskAlpha[cy * w + cx] ?? 0) >= 128;
}

/** Computes exact `JFA+1` step sequence using `floor(log2(R))` so pre-`+1` reach >= `R`. */
export function computeJfaPlusOneSteps(featherRadiusPx: number): number[] {
  if (!Number.isFinite(featherRadiusPx) || featherRadiusPx < 0) {
    throw new RangeError(`featherRadiusPx must be finite and >= 0, got ${featherRadiusPx}.`);
  }
  if (featherRadiusPx > MAX_FEATHER_RADIUS_PX) {
    throw new RangeError(
      `featherRadiusPx (${featherRadiusPx}) exceeds MAX_FEATHER_RADIUS_PX (${MAX_FEATHER_RADIUS_PX}).`,
    );
  }
  if (featherRadiusPx === 0) return [];
  const effectiveR = Math.max(1, featherRadiusPx);
  const steps: number[] = [];
  for (let step = 1 << Math.floor(Math.log2(effectiveR)); step >= 1; step >>= 1) {
    steps.push(step);
  }
  steps.push(1);
  return steps;
}

function isBoundaryPixel(
  maskAlpha: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
): boolean {
  const inside = isMaskInside(maskAlpha, w, h, x, y);
  return (
    inside !== isMaskInside(maskAlpha, w, h, x + 1, y) ||
    inside !== isMaskInside(maskAlpha, w, h, x - 1, y) ||
    inside !== isMaskInside(maskAlpha, w, h, x, y + 1) ||
    inside !== isMaskInside(maskAlpha, w, h, x, y - 1)
  );
}

function seedBoundaries(
  maskAlpha: Uint8Array,
  width: number,
  height: number,
  dst: Int32Array,
): void {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isBoundaryPixel(maskAlpha, width, height, x, y)) {
        const b = (y * width + x) * 3;
        dst[b] = x;
        dst[b + 1] = y;
        dst[b + 2] = 1;
      }
    }
  }
}

function readSeedCandidate(
  src: Int32Array,
  width: number,
  height: number,
  qx: number,
  qy: number,
): [number, number] | null {
  if (qx < 0 || qy < 0 || qx >= width || qy >= height) return null;
  const qb = (qy * width + qx) * 3;
  if (src[qb + 2] === 0) return null;
  return [src[qb] ?? 0, src[qb + 1] ?? 0];
}

function pickBestNeighbor(
  src: Int32Array,
  width: number,
  height: number,
  x: number,
  y: number,
  step: number,
): [number, number, number] {
  const selfBase = (y * width + x) * 3;
  let bx = src[selfBase] ?? 0;
  let by = src[selfBase + 1] ?? 0;
  let bs = src[selfBase + 2] ?? 0;
  let bestDist = bs === 0 ? Number.POSITIVE_INFINITY : (x - bx) ** 2 + (y - by) ** 2;

  for (let i = 0; i < 9; i += 1) {
    const dx = (i % 3) - 1;
    const dy = Math.floor(i / 3) - 1;
    const cand = readSeedCandidate(src, width, height, x + dx * step, y + dy * step);
    if (cand === null) continue;
    const dist = (x - cand[0]) ** 2 + (y - cand[1]) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bx = cand[0];
      by = cand[1];
      bs = 1;
    }
  }
  return [bx, by, bs];
}

function jfaStepCpu(
  src: Int32Array,
  dst: Int32Array,
  width: number,
  height: number,
  step: number,
): void {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [bx, by, bs] = pickBestNeighbor(src, width, height, x, y, step);
      const b = (y * width + x) * 3;
      dst[b] = bx;
      dst[b + 1] = by;
      dst[b + 2] = bs;
    }
  }
}

function resolvePixelAlpha(
  maskAlpha: Uint8Array,
  seeds: Int32Array,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number,
): number {
  const idx = y * width + x;
  const b = idx * 3;
  const inside = isMaskInside(maskAlpha, width, height, x, y);
  if (seeds[b + 2] === 0) return inside ? 1 : 0;
  const dist = Math.hypot(x - (seeds[b] ?? 0), y - (seeds[b + 1] ?? 0));
  return smoothstep(-radius, radius, inside ? dist : -dist);
}

function resolveSignedAlpha(
  maskAlpha: Uint8Array,
  seeds: Int32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      out[y * width + x] = resolvePixelAlpha(maskAlpha, seeds, width, height, x, y, radius);
    }
  }
  return out;
}

/** Pure-TS reference parity for `JFA_SEED_WGSL` + `JFA_STEP_WGSL` + `JFA_RESOLVE_WGSL`. */
export function computeJfaPlusOneSdfCpu(
  maskAlpha: Uint8Array,
  width: number,
  height: number,
  featherRadiusPx: number,
): Float32Array {
  const steps = computeJfaPlusOneSteps(featherRadiusPx);
  if (steps.length === 0) {
    return Float32Array.from(maskAlpha, (v) => v / 255);
  }
  const count = width * height;
  let cur = new Int32Array(count * 3);
  let next = new Int32Array(count * 3);
  seedBoundaries(maskAlpha, width, height, cur);
  for (const step of steps) {
    jfaStepCpu(cur, next, width, height, step);
    const swap = cur;
    cur = next;
    next = swap;
  }
  return resolveSignedAlpha(maskAlpha, cur, width, height, featherRadiusPx);
}
