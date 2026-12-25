import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import { type RefObject, useCallback, useState } from "react";
import { clampTimelineZoomPxPerSec } from "../timeline/types";
import { playheadAnchoredScroll } from "./timeline-viewport-scroll";
import { useTimelineFrameScheduler } from "./use-timeline-frame-scheduler";

export interface UseTimelineViewportParams {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly clockReader: IAudioClockReader;
  readonly zoomPxPerSec: number;
  readonly onZoomChange: (zoom: number) => void;
}

/** Controlled zoom/scroll with rAF-coalesced wheel events and playhead-anchored toolbar zoom. */
export function useTimelineViewport(p: UseTimelineViewportParams) {
  const { canvasRef, clockReader, zoomPxPerSec, onZoomChange } = p;
  const [scrollLeftPx, setScrollLeftPx] = useState(0);
  const scheduleViewport = useTimelineFrameScheduler(
    useCallback(
      (frame: { readonly zoom: number | null; readonly scroll: number }) => {
        setScrollLeftPx(frame.scroll);
        if (frame.zoom !== null) onZoomChange(frame.zoom);
      },
      [onZoomChange],
    ),
  );
  const handleZoomChange = useCallback(
    (rawZoom: number): void => {
      const next = clampTimelineZoomPxPerSec(rawZoom);
      if (next === Math.max(1, zoomPxPerSec)) return;
      const playheadFlicks = clockReader.getPlayheadFlicks();
      const canvasWidthPx = canvasRef.current?.clientWidth ?? 600;
      setScrollLeftPx((previous) =>
        playheadAnchoredScroll({
          nextZoom: next,
          currentZoom: zoomPxPerSec,
          previousScroll: previous,
          playheadFlicks,
          canvasWidthPx,
        }),
      );
      onZoomChange(next);
    },
    [canvasRef, clockReader, onZoomChange, zoomPxPerSec],
  );
  const handlePointerZoom = useCallback(
    (nextZoom: number, nextScroll: number) => scheduleViewport(nextZoom, nextScroll),
    [scheduleViewport],
  );
  const handleScrollChange = useCallback(
    (nextScroll: number) => scheduleViewport(null, nextScroll),
    [scheduleViewport],
  );
  return { scrollLeftPx, handleZoomChange, handlePointerZoom, handleScrollChange };
}
