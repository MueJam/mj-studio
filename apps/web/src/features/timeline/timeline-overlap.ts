import type { TimelineTrackView } from "./types";

export interface TimelineInterval {
  readonly id: string;
  readonly startFlicks: number;
  readonly durationFlicks: number;
}

export function rangesOverlap(
  aStartFlicks: number,
  aDurationFlicks: number,
  bStartFlicks: number,
  bDurationFlicks: number,
): boolean {
  return (
    aStartFlicks < bStartFlicks + bDurationFlicks && bStartFlicks < aStartFlicks + aDurationFlicks
  );
}

export function trackIntervals(track: TimelineTrackView, excludeId?: string): TimelineInterval[] {
  return track.items
    .filter((item) => item.id !== excludeId)
    .map((item) => ({
      id: item.id,
      startFlicks: item.startFlicks,
      durationFlicks: item.durationFlicks,
    }))
    .sort((a, b) => a.startFlicks - b.startFlicks || a.id.localeCompare(b.id));
}

export function overlapsOtherClip(
  track: TimelineTrackView,
  startFlicks: number,
  durationFlicks: number,
  excludeId?: string,
): boolean {
  return trackIntervals(track, excludeId).some((interval) =>
    rangesOverlap(startFlicks, durationFlicks, interval.startFlicks, interval.durationFlicks),
  );
}

/** Shifts a requested non-Main start right past any overlapping intervals (deterministic first-fit). */
export function findNonOverlappingStart(args: {
  readonly intervals: readonly TimelineInterval[];
  readonly startFlicks: number;
  readonly durationFlicks: number;
}): number {
  let candidate = Math.max(0, Math.round(args.startFlicks));
  const duration = Math.max(1, Math.round(args.durationFlicks));
  for (let pass = 0; pass < args.intervals.length + 1; pass += 1) {
    const hit = args.intervals.find((interval) =>
      rangesOverlap(candidate, duration, interval.startFlicks, interval.durationFlicks),
    );
    if (hit === undefined) return candidate;
    candidate = Math.max(candidate, hit.startFlicks + hit.durationFlicks);
  }
  return candidate;
}

export function findNonOverlappingTrackStart(
  track: TimelineTrackView,
  requestedStartFlicks: number,
  durationFlicks: number,
  excludeId?: string,
): number {
  return findNonOverlappingStart({
    intervals: trackIntervals(track, excludeId),
    startFlicks: requestedStartFlicks,
    durationFlicks,
  });
}
