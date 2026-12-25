import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { TimelineViewModel } from "../../timeline/types";

export interface SourceRange {
  readonly startFlicks: number;
  readonly endFlicks: number;
}

export const MS_FLICKS = FLICKS_PER_SECOND / 1_000;

export function frameStepFlicks(model: TimelineViewModel): number {
  return Math.max(
    1,
    Math.round((FLICKS_PER_SECOND * Math.max(1, model.fpsDen)) / Math.max(1, model.fpsNum)),
  );
}

export function sourceToTimelineOffset(deltaSourceFlicks: number, speed: number): number {
  return speed === 1 ? deltaSourceFlicks : Math.round(deltaSourceFlicks / speed);
}

export function timelineToSourceOffset(deltaTimelineFlicks: number, speed: number): number {
  return speed === 1 ? deltaTimelineFlicks : Math.round(deltaTimelineFlicks * speed);
}

export function makeUniqueSliceId(
  prefix: string,
  baseId: string,
  seq: number,
  taken: Set<string>,
): string {
  const stem = baseId.replace(/^(?:rc|sil|ord)-+/g, "").slice(0, 14) || "clip";
  let candidate = `${prefix}-${stem}-${seq}`;
  let bump = seq;
  while (taken.has(candidate)) {
    bump += 1;
    candidate = `${prefix}-${stem}-${bump}`;
  }
  taken.add(candidate);
  return candidate;
}

export function collectModelIds(model: TimelineViewModel): Set<string> {
  const ids = new Set<string>();
  for (const track of model.tracks) {
    for (const item of track.items) ids.add(item.id);
  }
  return ids;
}

export function mergeSourceRanges(ranges: readonly SourceRange[]): readonly SourceRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort(
    (a, b) => a.startFlicks - b.startFlicks || a.endFlicks - b.endFlicks,
  );
  const out: SourceRange[] = [];
  for (const r of sorted) {
    if (r.endFlicks <= r.startFlicks) continue;
    const prev = out[out.length - 1];
    if (prev !== undefined && r.startFlicks <= prev.endFlicks) {
      out[out.length - 1] = {
        startFlicks: prev.startFlicks,
        endFlicks: Math.max(prev.endFlicks, r.endFlicks),
      };
    } else {
      out.push(r);
    }
  }
  return out;
}

export function subtractSourceRanges(
  base: SourceRange,
  cuts: readonly SourceRange[],
): readonly SourceRange[] {
  const merged = mergeSourceRanges(cuts);
  const kept: SourceRange[] = [];
  let cursor = base.startFlicks;
  for (const cut of merged) {
    if (cut.endFlicks <= cursor || cut.startFlicks >= base.endFlicks) continue;
    if (cut.startFlicks > cursor) kept.push({ startFlicks: cursor, endFlicks: cut.startFlicks });
    cursor = Math.max(cursor, cut.endFlicks);
  }
  if (cursor < base.endFlicks) kept.push({ startFlicks: cursor, endFlicks: base.endFlicks });
  return kept;
}
