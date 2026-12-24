// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AST/validator helpers keep invariants co-located
import type { CubicBezier, EasingName, EasingSpec, KeyframesSpec } from "./components";

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const NAMED_EASING: Readonly<Record<EasingName, (t: number) => number>> = {
  linear: (t) => t,
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - (1 - t) ** 3,
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  easeOutBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
};

export function cubicBezierEasing(x1: number, y1: number, x2: number, y2: number): CubicBezier {
  return Object.freeze([x1, y1, x2, y2]) as CubicBezier;
}

function sampleCurve(a: number, b: number, t: number): number {
  return ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
}

function sampleDerivative(a: number, b: number, t: number): number {
  return (3 * (1 - 3 * b + 3 * a) * t + 2 * (3 * b - 6 * a)) * t + 3 * a;
}

function solveBezierParameter(x: number, x1: number, x2: number): number {
  let t = x;
  for (let index = 0; index < 8; index += 1) {
    const error = sampleCurve(x1, x2, t) - x;
    if (Math.abs(error) < 1e-6) return t;
    const derivative = sampleDerivative(x1, x2, t);
    if (Math.abs(derivative) < 1e-6) break;
    t -= error / derivative;
  }
  let low = 0;
  let high = 1;
  t = x;
  for (let index = 0; index < 20; index += 1) {
    const value = sampleCurve(x1, x2, t);
    if (Math.abs(value - x) < 1e-6) return t;
    if (value < x) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return t;
}

export function applyEasing(spec: EasingSpec | undefined, progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  if (spec === undefined) return t;
  if (typeof spec === "string") {
    const fn = NAMED_EASING[spec];
    return fn === undefined ? t : fn(t);
  }
  const [x1, y1, x2, y2] = spec.cubicBezier;
  const param = solveBezierParameter(t, x1, x2);
  return sampleCurve(y1, y2, param);
}

export interface InterpolateOptions {
  readonly easing?: EasingSpec;
  readonly extrapolateLeft?: "clamp" | "extend";
  readonly extrapolateRight?: "clamp" | "extend";
}

function assertNumberArray(values: readonly number[], label: string): void {
  if (values.length === 0 || values.some((value) => !Number.isFinite(value))) {
    throw new RangeError(`${label} must contain finite numbers.`);
  }
}

/** Remotion-style numeric interpolation over sorted input/output ranges. */
export function interpolate(
  frame: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  options: InterpolateOptions = {},
): number {
  if (!Number.isFinite(frame)) throw new RangeError("frame must be finite.");
  assertNumberArray(inputRange, "inputRange");
  assertNumberArray(outputRange, "outputRange");
  if (inputRange.length !== outputRange.length || inputRange.length < 2) {
    throw new RangeError("inputRange and outputRange must have equal length >= 2.");
  }
  for (let i = 1; i < inputRange.length; i += 1) {
    if ((inputRange[i] ?? 0) <= (inputRange[i - 1] ?? 0)) {
      throw new RangeError("inputRange must be strictly increasing.");
    }
  }
  const firstIn = inputRange[0] ?? 0;
  const lastIn = inputRange[inputRange.length - 1] ?? 0;
  const leftMode = options.extrapolateLeft ?? "clamp";
  const rightMode = options.extrapolateRight ?? "clamp";
  if (frame <= firstIn) {
    if (leftMode === "clamp") return outputRange[0] ?? 0;
    return extrapolateSegment(frame, inputRange, outputRange, 0, options.easing);
  }
  if (frame >= lastIn) {
    if (rightMode === "clamp") return outputRange[outputRange.length - 1] ?? 0;
    return extrapolateSegment(
      frame,
      inputRange,
      outputRange,
      inputRange.length - 2,
      options.easing,
    );
  }
  for (let i = 0; i < inputRange.length - 1; i += 1) {
    const inEnd = inputRange[i + 1] ?? 0;
    if (frame <= inEnd)
      return extrapolateSegment(frame, inputRange, outputRange, i, options.easing);
  }
  return outputRange[outputRange.length - 1] ?? 0;
}

function extrapolateSegment(
  frame: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  index: number,
  easing: EasingSpec | undefined,
): number {
  const inStart = inputRange[index] ?? 0;
  const inEnd = inputRange[index + 1] ?? inStart + 1;
  const outStart = outputRange[index] ?? 0;
  const outEnd = outputRange[index + 1] ?? 0;
  const raw = (frame - inStart) / (inEnd - inStart);
  const eased = applyEasing(easing, raw);
  return outStart + (outEnd - outStart) * eased;
}

export interface SpringConfig {
  readonly damping?: number;
  readonly stiffness?: number;
  readonly mass?: number;
  readonly overshootClamping?: boolean;
}

export interface SpringOptions {
  readonly frame: number;
  readonly fps: number;
  readonly from?: number;
  readonly to?: number;
  readonly config?: SpringConfig;
}

/** Deterministic damped-harmonic spring (Remotion-like) evaluated from frame/fps. */
export function spring(options: SpringOptions): number {
  const { frame, fps } = options;
  if (!Number.isFinite(frame) || !Number.isFinite(fps) || fps <= 0) {
    throw new RangeError("spring requires finite frame and positive fps.");
  }
  const from = options.from ?? 0;
  const to = options.to ?? 1;
  const mass = options.config?.mass ?? 1;
  const stiffness = options.config?.stiffness ?? 100;
  const damping = options.config?.damping ?? 10;
  if (mass <= 0 || stiffness <= 0 || damping < 0) {
    throw new RangeError("spring config mass/stiffness must be > 0 and damping >= 0.");
  }
  const t = Math.max(0, frame) / fps;
  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  let value: number;
  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const envelope = Math.exp(-zeta * omega0 * t);
    value =
      1 - envelope * (Math.cos(omegaD * t) + ((zeta * omega0) / omegaD) * Math.sin(omegaD * t));
  } else {
    const envelope = Math.exp(-omega0 * t);
    value = 1 - envelope * (1 + omega0 * t);
  }
  if (options.config?.overshootClamping === true) value = Math.min(1, Math.max(0, value));
  return from + (to - from) * value;
}

interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

function parseHexColor(value: string): Rgba | null {
  if (!HEX_COLOR_REGEX.test(value)) return null;
  const hex = value.slice(1);
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
  return { r, g, b, a };
}

function formatHexColor(color: Rgba): string {
  const channel = (v: number) =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, "0");
  const alpha = Math.round(Math.min(1, Math.max(0, color.a)) * 255);
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}${alpha === 255 ? "" : alpha.toString(16).padStart(2, "0")}`;
}

function interpolateColor(from: string, to: string, progress: number): string {
  const a = parseHexColor(from);
  const b = parseHexColor(to);
  if (a === null || b === null) return progress < 0.5 ? from : to;
  return formatHexColor({
    r: a.r + (b.r - a.r) * progress,
    g: a.g + (b.g - a.g) * progress,
    b: a.b + (b.b - a.b) * progress,
    a: a.a + (b.a - a.a) * progress,
  });
}

/** Evaluates a keyframe sequence at a local frame (clamped at both ends). */
export function evaluateKeyframes(spec: KeyframesSpec, frame: number): number | string {
  const frames = spec.frames;
  if (frames.length === 0) throw new RangeError("Keyframes must not be empty.");
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (first === undefined || last === undefined)
    throw new RangeError("Keyframes missing endpoints.");
  if (frame <= first.frame) return first.value;
  if (frame >= last.frame) return last.value;
  for (let index = 0; index < frames.length - 1; index += 1) {
    const left = frames[index];
    const right = frames[index + 1];
    if (left === undefined || right === undefined) continue;
    if (frame <= right.frame) {
      const span = right.frame - left.frame;
      const progress = span <= 0 ? 1 : (frame - left.frame) / span;
      const eased = applyEasing(right.easing, progress);
      if (typeof left.value === "number" && typeof right.value === "number") {
        return left.value + (right.value - left.value) * eased;
      }
      if (typeof left.value === "string" && typeof right.value === "string") {
        return interpolateColor(left.value, right.value, eased);
      }
      return eased < 0.5 ? left.value : right.value;
    }
  }
  return last.value;
}
