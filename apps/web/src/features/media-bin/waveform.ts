const DEFAULT_MAX_POINTS = 64;

function maxOfRange(values: Float32Array, start: number, end: number): number {
  let max = 0;
  for (let index = start; index < end; index += 1) {
    const value = values[index] ?? 0;
    if (Number.isFinite(value) && value > max) max = value;
  }
  return max;
}

function downsampleLevel(level: Float32Array, maxPoints: number): number[] {
  if (level.length <= maxPoints) {
    return Array.from(level, (value) => (Number.isFinite(value) ? Math.max(0, value) : 0));
  }
  const output: number[] = [];
  for (let bucket = 0; bucket < maxPoints; bucket += 1) {
    const start = Math.floor((bucket * level.length) / maxPoints);
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * level.length) / maxPoints));
    output.push(maxOfRange(level, start, Math.min(level.length, end)));
  }
  return output;
}

function normalize(values: readonly number[]): number[] {
  let maxPeak = 0;
  for (const value of values) {
    if (Number.isFinite(value) && value > maxPeak) maxPeak = value;
  }
  const scale = maxPeak > 0 ? 1 / maxPeak : 1;
  return values.map((value) => {
    const normalized = Number.isFinite(value) ? Math.max(0, Math.min(1, value * scale)) : 0;
    return Number(normalized.toFixed(4));
  });
}

/**
 * Reduces an MJPK peak pyramid's levels to a bounded waveform array (`<= maxPoints`),
 * independent of media duration or MJPK's fixed 8-level depth.
 */
export function reduceWaveformLevels(
  levels: readonly Float32Array[],
  maxPoints = DEFAULT_MAX_POINTS,
): number[] {
  if (levels.length === 0 || maxPoints <= 0) return [];
  const base = levels.reduce((longest, level) => (level.length > longest.length ? level : longest));
  const coarsest = levels[levels.length - 1] ?? base;
  const source = coarsest.length <= maxPoints ? coarsest : base;
  return normalize(downsampleLevel(source, Math.max(1, Math.floor(maxPoints))));
}
