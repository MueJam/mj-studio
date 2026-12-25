"use client";

import type { KeyboardEvent } from "react";
import {
  STUDIO_TIMELINE_SIZES,
  type StudioTimelineSize,
} from "../../../studio-runtime/stage/types";
import styles from "../../../styles/studio/studio-timeline.module.css";
import { useStudioCopy } from "../chrome/copy";

export interface StudioTimelineResizerProps {
  readonly size: StudioTimelineSize;
  readonly onChange: (next: StudioTimelineSize) => void;
}

function cycleSize(current: StudioTimelineSize, step: number): StudioTimelineSize {
  const index = STUDIO_TIMELINE_SIZES.indexOf(current);
  const next = Math.max(0, Math.min(STUDIO_TIMELINE_SIZES.length - 1, index + step));
  return STUDIO_TIMELINE_SIZES[next] ?? "comfort";
}

export function StudioTimelineResizer({ size, onChange }: StudioTimelineResizerProps) {
  const copy = useStudioCopy();

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      onChange(cycleSize(size, 1));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      onChange(cycleSize(size, -1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const idx = STUDIO_TIMELINE_SIZES.indexOf(size);
      onChange(STUDIO_TIMELINE_SIZES[(idx + 1) % STUDIO_TIMELINE_SIZES.length] ?? "comfort");
    }
  }

  return (
    <button
      type="button"
      className={styles.resizer}
      aria-label={copy.timeline.resizeLabel}
      title={copy.timeline.resizeHint}
      data-testid="timeline-resizer"
      data-size={size}
      onClick={() => {
        const idx = STUDIO_TIMELINE_SIZES.indexOf(size);
        onChange(STUDIO_TIMELINE_SIZES[(idx + 1) % STUDIO_TIMELINE_SIZES.length] ?? "comfort");
      }}
      onKeyDown={handleKeyDown}
    >
      <span className={styles.resizerHandle} aria-hidden="true" />
    </button>
  );
}
