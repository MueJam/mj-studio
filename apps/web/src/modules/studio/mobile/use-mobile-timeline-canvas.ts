"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { type RefObject, useCallback, useEffect, useMemo, useRef } from "react";
import type { IStudioPlaybackBridge, StudioTheme } from "../../../studio-runtime/stage/types";
import type { TimelineViewModel } from "../../../studio-runtime/timeline/types";
import {
  capMobileDpr,
  DEFAULT_MOBILE_PX_PER_SEC,
  drawMobileTimeline,
  MOBILE_LANE_HEIGHT_PX,
  MOBILE_RULER_HEIGHT_PX,
  type MobileCanvasPalette,
  readMobileCanvasPalette,
  type TouchClipBounds,
  type TouchTimelineMetrics,
} from "../touch";

export function buildClipBounds(model: TimelineViewModel): readonly TouchClipBounds[] {
  const clips: TouchClipBounds[] = [];
  for (let i = 0; i < model.tracks.length; i += 1) {
    const track = model.tracks[i];
    if (track === undefined) continue;
    for (const item of track.items) {
      if (item.kind !== "clip") continue;
      clips.push({
        clipId: item.id,
        trackIndex: i,
        startFlicks: item.startFlicks,
        durationFlicks: item.durationFlicks,
      });
    }
  }
  return clips;
}

export function syncSliderAria(
  canvas: HTMLCanvasElement | null,
  flicks: number,
  durationFlicks: number,
): void {
  if (canvas === null) return;
  const maxMs = Math.max(1, Math.round((durationFlicks / FLICKS_PER_SECOND) * 1000));
  const nowMs = Math.max(0, Math.min(maxMs, Math.round((flicks / FLICKS_PER_SECOND) * 1000)));
  canvas.setAttribute("aria-valuemax", String(maxMs));
  canvas.setAttribute("aria-valuenow", String(nowMs));
  canvas.setAttribute("aria-valuetext", `${(nowMs / 1000).toFixed(2)}s`);
}

export function tryCapturePointer(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Synthetic multi-pointer events (e.g. automated tests) have no native pointer.
  }
}

export function tryReleasePointer(el: HTMLElement, pointerId: number): void {
  try {
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
  } catch {
    // Synthetic pointer release may fail cleanly when capture was never established.
  }
}

export function computeMaxScrollPx(durationFlicks: number, widthPx: number, zoom: number): number {
  const totalWidth =
    (Math.max(FLICKS_PER_SECOND, durationFlicks) / FLICKS_PER_SECOND) *
    (DEFAULT_MOBILE_PX_PER_SEC * zoom);
  return Math.max(0, Math.round(totalWidth - widthPx));
}

export function useMobileTimelineCanvas(params: {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly selectedClipId: string | null;
  readonly theme: StudioTheme;
  readonly zoom: number;
  readonly scrollLeftPx: number;
}) {
  const { canvasRef, bridge, model, selectedClipId, theme, zoom, scrollLeftPx } = params;
  const rectRef = useRef({
    width: 320,
    height: MOBILE_RULER_HEIGHT_PX + MOBILE_LANE_HEIGHT_PX * 3,
    xPx: 0,
    yPx: 0,
  });
  const paletteRef = useRef<MobileCanvasPalette | null>(null);
  const dprRef = useRef(1);
  const clips = useMemo(() => buildClipBounds(model), [model]);
  const heightPx =
    MOBILE_RULER_HEIGHT_PX + Math.max(1, model.tracks.length) * MOBILE_LANE_HEIGHT_PX;
  const stateRef = useRef({ model, clips, selectedClipId, zoom, scrollLeftPx, heightPx });
  stateRef.current = { model, clips, selectedClipId, zoom, scrollLeftPx, heightPx };

  const getMetrics = useCallback(
    (): TouchTimelineMetrics => ({
      widthPx: rectRef.current.width,
      scrollLeftPx: stateRef.current.scrollLeftPx,
      zoom: stateRef.current.zoom,
      durationFlicks: Math.max(FLICKS_PER_SECOND, stateRef.current.model.durationFlicks),
      pxPerSec: DEFAULT_MOBILE_PX_PER_SEC,
    }),
    [],
  );

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas === null || ctx === null || ctx === undefined) return;
    const palette = paletteRef.current ?? readMobileCanvasPalette(canvas);
    paletteRef.current = palette;
    const dpr = dprRef.current;
    const cur = stateRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMobileTimeline({
      ctx,
      widthPx: rectRef.current.width,
      heightPx: cur.heightPx,
      trackCount: cur.model.tracks.length,
      clips: cur.clips,
      selectedClipId: cur.selectedClipId,
      playheadFlicks: bridge.clockReader.getPlayheadFlicks(),
      metrics: getMetrics(),
      palette,
    });
  }, [bridge, canvasRef, getMetrics]);

  /** Measures bounding box without resetting canvas backing pixels. */
  const measureRect = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return rectRef.current;
    const box = canvas.getBoundingClientRect();
    const width = Math.max(120, Math.round(box.width));
    const h = stateRef.current.heightPx;
    rectRef.current = { width, height: h, xPx: box.left, yPx: box.top };
    return rectRef.current;
  }, [canvasRef]);

  /** Resizes canvas backing store only when pixel width, height, or DPR actually changes. */
  const resizeIfChanged = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const box = measureRect();
    const dpr = capMobileDpr(window.devicePixelRatio);
    const nextW = Math.round(box.width * dpr);
    const nextH = Math.round(box.height * dpr);
    if (canvas.width !== nextW || canvas.height !== nextH || dprRef.current !== dpr) {
      dprRef.current = dpr;
      canvas.width = nextW;
      canvas.height = nextH;
    }
    drawFrame();
  }, [canvasRef, drawFrame, measureRect]);

  useEffect(() => {
    void theme;
    const canvas = canvasRef.current;
    if (canvas === null) return;
    paletteRef.current = readMobileCanvasPalette(canvas);
    drawFrame();
  }, [canvasRef, drawFrame, theme]);

  // Redraw cleanly on zoom/scroll/model/selection changes without reallocating or recreating RO.
  useEffect(() => {
    void model;
    void clips;
    void selectedClipId;
    void zoom;
    void scrollLeftPx;
    resizeIfChanged();
    syncSliderAria(canvasRef.current, bridge.clockReader.getPlayheadFlicks(), model.durationFlicks);
  }, [bridge, canvasRef, clips, model, resizeIfChanged, scrollLeftPx, selectedClipId, zoom]);

  // Single stable ResizeObserver across the canvas lifetime.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;
    resizeIfChanged();
    const ro = new ResizeObserver(() => resizeIfChanged());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [canvasRef, resizeIfChanged]);

  useEffect(() => {
    let rafId: number | null = null;
    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      syncSliderAria(
        canvasRef.current,
        bridge.clockReader.getPlayheadFlicks(),
        stateRef.current.model.durationFlicks,
      );
    };
    const tick = () => {
      drawFrame();
      if (bridge.isPlaying()) rafId = requestAnimationFrame(tick);
      else stopLoop();
    };
    const startLoop = () => {
      if (rafId === null) rafId = requestAnimationFrame(tick);
    };
    if (bridge.isPlaying()) startLoop();
    const unsub = bridge.subscribePlaying?.((playing) => {
      if (playing) startLoop();
      else {
        stopLoop();
        drawFrame();
      }
    });
    return () => {
      unsub?.();
      stopLoop();
    };
  }, [bridge, canvasRef, drawFrame]);

  return { clips, heightPx, rectRef, getMetrics, drawFrame, measureRect };
}
