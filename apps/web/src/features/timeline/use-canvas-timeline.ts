import { useEffect, useRef } from "react";
import { CanvasTimelineEngine } from "./timeline-engine";
import type { UseCanvasTimelineParams } from "./types";

export interface UseCanvasTimelineResult {
  readonly cancelDrag: () => void;
}

/** Thin hook (`<= 60` LOC) binding `CanvasTimelineEngine` with zero React playback state. */
export function useCanvasTimeline(p: UseCanvasTimelineParams): UseCanvasTimelineResult {
  const engineRef = useRef<CanvasTimelineEngine | null>(null);
  const callbacksRef = useRef(p.callbacks);
  callbacksRef.current = p.callbacks;
  const { canvasRef, timecodeRef, clockReader, model, options, theme } = p;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const engine = new CanvasTimelineEngine({
      canvas,
      timecodeEl: timecodeRef.current,
      clockReader,
      model,
      renderOptions: options,
      callbacks: {
        onSelectClip: (clipId) => callbacksRef.current.onSelectClip(clipId),
        onSeekFlicks: (flicks) => callbacksRef.current.onSeekFlicks(flicks),
        onMoveClip: (clipId, trackId, start) =>
          callbacksRef.current.onMoveClip(clipId, trackId, start),
        onTrimClip: (clipId, edge, start, duration, sourceIn) =>
          callbacksRef.current.onTrimClip(clipId, edge, start, duration, sourceIn),
      },
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // Engine is created once per canvas element; model/options update via effects below.
  }, [canvasRef, timecodeRef, clockReader]);

  useEffect(() => {
    engineRef.current?.updateModel(model);
  }, [model]);
  useEffect(() => {
    engineRef.current?.updateOptions(options);
  }, [options]);

  useEffect(() => {
    void theme;
    engineRef.current?.refreshPalette();
  }, [theme]);

  const cancelDrag = (): void => {
    engineRef.current?.cancelDrag();
  };

  return { cancelDrag };
}
