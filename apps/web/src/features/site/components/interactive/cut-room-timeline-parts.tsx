import { DEMO_COPY, fillTemplate } from "../../data/demo";
import type { TimelineClipItem, TimelineItem } from "../../lib/demo-machine";

export const RULER_STOPS = [0, 0.25, 0.5, 0.75, 1] as const;

export function isClipItem(item: TimelineItem): item is TimelineClipItem {
  return item.kind === "clip";
}

function captionBlockClass(ghost: boolean, preview: boolean): string {
  const classes = ["cutroom__caption-block"];
  if (ghost) classes.push("is-ghost");
  if (preview) classes.push("is-preview");
  return classes.join(" ");
}

interface CaptionBlockProps {
  item: TimelineClipItem;
  index: string;
  ghost: boolean;
  preview: boolean;
}

export function CaptionBlock({ item, index, ghost, preview }: CaptionBlockProps) {
  const copy = DEMO_COPY.timeline;
  return (
    <div className={captionBlockClass(ghost, preview)} data-clip={item.id}>
      <span aria-hidden="true">{ghost ? "+ " : ""}</span>
      {fillTemplate(copy.captionTemplate, { index })}
    </div>
  );
}
