"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useRef, useState } from "react";
import type { IStudioPlaybackBridge, StudioTheme } from "../../../studio-runtime/stage/types";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import type { TimelineViewModel } from "../../../studio-runtime/timeline/types";
import { clampZoom } from "../touch";
import type { MobileStudioCopy } from "./mobile-copy";
import { MobileTimelineBar } from "./mobile-timeline-bar";
import { computeMaxScrollPx, useMobileTimelineCanvas } from "./use-mobile-timeline-canvas";
import { useMobileTimelineGestures } from "./use-mobile-timeline-gestures";

export interface MobileTouchTimelineProps {
  readonly copy: MobileStudioCopy;
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly controller: TimelineController;
  readonly selectedClipId: string | null;
  readonly theme: StudioTheme;
  readonly onSelectClip: (clipId: string) => void;
  readonly onGestureActiveChange: (active: boolean) => void;
}

export function MobileTouchTimeline(p: MobileTouchTimelineProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const badgeRef = useRef<HTMLSpanElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [scrollLeftPx, setScrollLeftPx] = useState(0);

  const canvas = useMobileTimelineCanvas({
    canvasRef,
    bridge: p.bridge,
    model: p.model,
    selectedClipId: p.selectedClipId,
    theme: p.theme,
    zoom,
    scrollLeftPx,
  });

  const maxScrollPx = computeMaxScrollPx(
    p.model.durationFlicks,
    canvas.rectRef.current.width,
    zoom,
  );
  const safeScrollPx = Math.min(scrollLeftPx, maxScrollPx);

  const gestures = useMobileTimelineGestures({
    bridge: p.bridge,
    model: p.model,
    controller: p.controller,
    selectedClipId: p.selectedClipId,
    clips: canvas.clips,
    canvasRef,
    badgeRef,
    rectRef: canvas.rectRef,
    getMetrics: canvas.getMetrics,
    drawFrame: canvas.drawFrame,
    measureRect: canvas.measureRect,
    onSelectClip: p.onSelectClip,
    onGestureActiveChange: p.onGestureActiveChange,
    onZoomUpdate: (nextZoom, nextScroll) => {
      setZoom(nextZoom);
      setScrollLeftPx(nextScroll);
    },
  });

  const maxMs = Math.max(1, Math.round((p.model.durationFlicks / FLICKS_PER_SECOND) * 1000));
  const updateZoom = (next: number) => {
    const clamped = clampZoom(next);
    setZoom(clamped);
    setScrollLeftPx((prev) =>
      Math.min(
        prev,
        computeMaxScrollPx(p.model.durationFlicks, canvas.rectRef.current.width, clamped),
      ),
    );
  };

  return (
    <section aria-label={p.copy.timelineLabel} className="flex flex-1 flex-col bg-paper-deep">
      <MobileTimelineBar
        copy={p.copy}
        zoom={zoom}
        badgeRef={badgeRef}
        onZoomOut={() => updateZoom(zoom / 1.25)}
        onZoomIn={() => updateZoom(zoom * 1.25)}
      />
      <div dir="ltr" className="relative flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-2">
        <canvas
          ref={canvasRef}
          role="slider"
          tabIndex={0}
          aria-label={p.copy.timelineLabel}
          aria-valuemin={0}
          aria-valuemax={maxMs}
          aria-valuenow={0}
          data-testid="mobile-timeline-canvas"
          data-gesture-mode="idle"
          data-zoom={String(zoom)}
          data-scroll-x={String(safeScrollPx)}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={gestures.onKeyDown}
          onPointerDown={gestures.onPointerDown}
          onPointerMove={gestures.onPointerMove}
          onPointerUp={(e) => gestures.finishPointer(e, false)}
          onPointerCancel={(e) => gestures.finishPointer(e, true)}
          className="block w-full select-none touch-none rounded-xs border border-border-subtle bg-paper-deep"
        />
        {maxScrollPx > 0 ? (
          <input
            type="range"
            dir="ltr"
            aria-label={p.copy.panLabel}
            data-testid="mobile-timeline-pan"
            min={0}
            max={maxScrollPx}
            value={safeScrollPx}
            onChange={(e) => setScrollLeftPx(Number(e.target.value))}
            className="min-h-6 w-full accent-iris"
          />
        ) : null}
      </div>
    </section>
  );
}
