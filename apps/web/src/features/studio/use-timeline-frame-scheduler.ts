import { useCallback, useEffect, useRef } from "react";

export interface ViewportFrameRequest {
  readonly zoom: number | null;
  readonly scroll: number;
}

/** Coalesces continuous wheel/pinch viewport updates into at most one React commit per frame. */
export function useTimelineFrameScheduler(
  apply: (frame: ViewportFrameRequest) => void,
): (zoom: number | null, scroll: number) => void {
  const frameRef = useRef<number | null>(null);
  const pendingRef = useRef<ViewportFrameRequest | null>(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );
  return useCallback((zoom: number | null, scroll: number): void => {
    const previous = pendingRef.current;
    pendingRef.current = { zoom: zoom ?? previous?.zoom ?? null, scroll };
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending !== null) applyRef.current(pending);
    });
  }, []);
}
