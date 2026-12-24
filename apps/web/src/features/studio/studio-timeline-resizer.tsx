import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { STUDIO_TIMELINE_SIZES, type StudioTimelineSize } from "../viewport/types";

const SIZE_LABELS: Readonly<Record<StudioTimelineSize, string>> = {
  compact: "Compact timeline",
  comfort: "Comfort timeline",
  tall: "Tall timeline",
};

const DRAG_STEP_PX = 58;

export interface StudioTimelineResizerProps {
  readonly size: StudioTimelineSize;
  readonly onChange: (size: StudioTimelineSize) => void;
}

function clampIndex(index: number): number {
  return Math.min(STUDIO_TIMELINE_SIZES.length - 1, Math.max(0, index));
}

/** Pointer-draggable / keyboard-accessible splitter between the stage and timeline (CSP-safe). */
export function StudioTimelineResizer({ size, onChange }: StudioTimelineResizerProps) {
  const index = Math.max(0, STUDIO_TIMELINE_SIZES.indexOf(size));
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    readonly pointerId: number;
    readonly startY: number;
    readonly startIndex: number;
    lastIndex: number;
  } | null>(null);

  const applyIndex = (nextIndex: number): void => {
    const next = STUDIO_TIMELINE_SIZES[clampIndex(nextIndex)];
    if (next !== undefined && next !== size) onChange(next);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startIndex: index,
      lastIndex: index,
    };
    setDragging(true);
  };
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const delta = drag.startY - event.clientY;
    const nextIndex = clampIndex(drag.startIndex + Math.round(delta / DRAG_STEP_PX));
    if (nextIndex === drag.lastIndex) return;
    drag.lastIndex = nextIndex;
    applyIndex(nextIndex);
  };
  const finishDrag = (event: PointerEvent<HTMLDivElement>): void => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture already released (synthetic/test pointers).
    }
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      applyIndex(index + 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      applyIndex(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      applyIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      applyIndex(STUDIO_TIMELINE_SIZES.length - 1);
    }
  };

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: draggable window splitter uses separator semantics */}
      <div
        className="studio-timeline-resizer"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize timeline height"
        aria-valuemin={0}
        aria-valuemax={STUDIO_TIMELINE_SIZES.length - 1}
        aria-valuenow={index}
        aria-valuetext={SIZE_LABELS[size]}
        title="Drag up or down to resize the timeline"
        tabIndex={0}
        data-dragging={dragging ? "true" : "false"}
        data-testid="timeline-resizer"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={handleKeyDown}
      >
        <span className="studio-timeline-resizer__grip" aria-hidden="true" />
      </div>
      <span className="visually-hidden" data-testid="timeline-size-label">
        {size}
      </span>
    </>
  );
}
