import { DEMO_COPY, fillTemplate, formatSeconds, getClipSpec } from "../data/demo";
import type { TimelineItem } from "./demo-machine";
import { formatTimecode } from "./format";

export function buildClipNumbers(items: readonly TimelineItem[]): {
  readonly clipNumber: Map<string, string>;
  readonly clipCount: number;
} {
  const clipNumber = new Map<string, string>();
  let clipCount = 0;
  for (const item of items) {
    if (item.kind === "clip") {
      clipCount += 1;
      clipNumber.set(item.id, String(clipCount).padStart(2, "0"));
    }
  }
  return { clipNumber, clipCount };
}

export function buildTimelineSummary(
  items: readonly TimelineItem[],
  clipNumber: ReadonlyMap<string, string>,
  durationSec: number,
): string {
  const copy = DEMO_COPY.timeline;
  const summaryParts = items.map((item) => {
    if (item.kind === "clip") {
      const spec = getClipSpec(item.id);
      const label = fillTemplate(copy.clipTemplate, {
        index: clipNumber.get(item.id) ?? "01",
        title: spec.title,
      });
      return fillTemplate(copy.summary.clip, { label, seconds: formatSeconds(item.durationSec) });
    }
    return fillTemplate(copy.summary.gap, { seconds: formatSeconds(item.durationSec) });
  });
  return `${copy.summary.prefix}${summaryParts.join(copy.summary.separator)} ${fillTemplate(copy.summary.total, { seconds: formatSeconds(durationSec) })}`;
}

export function formatTimelineMeta(clips: number, durationSec: number): string {
  return fillTemplate(DEMO_COPY.timeline.metaTemplate, {
    clips,
    duration: formatTimecode(durationSec),
  });
}
