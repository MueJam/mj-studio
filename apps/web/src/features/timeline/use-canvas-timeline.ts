import { useEffect, useRef } from "react";
import { canvasXToFlicks } from "./time-format";
import { CanvasTimelineEngine } from "./timeline-engine";
import type { UseCanvasTimelineParams } from "./types";

/** Thin hook (`<= 60` LOC) binding `CanvasTimelineEngine` with zero React playback state. */
export function useCanvasTimeline(p: UseCanvasTimelineParams): {
  readonly handlePointerDown: (clientX: number) => void;
} {
  const engineRef = useRef<CanvasTimelineEngine | null>(null);
  const { canvasRef, timecodeRef, clockReader, model, options, theme, onDiscreteSeek } = p;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const engine = new CanvasTimelineEngine({
      canvas,
      timecodeEl: timecodeRef.current,
      clockReader,
      model,
      renderOptions: options,
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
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

  const handlePointerDown = (clientX: number): void => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const rect = canvas.getBoundingClientRect();
    const target = canvasXToFlicks(
      clientX - rect.left,
      options.zoomPxPerSec,
      options.scrollLeftPx,
      model.durationFlicks,
    );
    canvas.setAttribute("aria-valuenow", String(target));
    onDiscreteSeek(target);
  };

  return { handlePointerDown };
}
