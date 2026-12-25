"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
} from "react";
import type { IStudioPlaybackBridge } from "../../../studio-runtime/stage/types";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import {
  findClipLocation,
  frameDurationFlicks,
} from "../../../studio-runtime/timeline/timeline-queries";
import type { TimelineViewModel } from "../../../studio-runtime/timeline/types";
import { LONG_PRESS_MS, TouchGestureMachine } from "../touch";
import {
  syncSliderAria,
  tryCapturePointer,
  tryReleasePointer,
  type useMobileTimelineCanvas,
} from "./use-mobile-timeline-canvas";

export interface UseMobileTimelineGesturesParams {
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly controller: TimelineController;
  readonly selectedClipId: string | null;
  readonly clips: ReturnType<typeof useMobileTimelineCanvas>["clips"];
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly badgeRef: RefObject<HTMLSpanElement | null>;
  readonly rectRef: ReturnType<typeof useMobileTimelineCanvas>["rectRef"];
  readonly getMetrics: ReturnType<typeof useMobileTimelineCanvas>["getMetrics"];
  readonly drawFrame: ReturnType<typeof useMobileTimelineCanvas>["drawFrame"];
  readonly measureRect: ReturnType<typeof useMobileTimelineCanvas>["measureRect"];
  readonly onSelectClip: (clipId: string) => void;
  readonly onGestureActiveChange: (active: boolean) => void;
  readonly onZoomUpdate: (zoom: number, scrollLeftPx: number) => void;
}

interface TrimBaseline {
  readonly clipId: string;
  readonly edge: "start" | "end";
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly sourceInFlicks: number;
  readonly minFrameFlicks: number;
  accumDeltaFlicks: number;
}

function applyBaselineTrim(
  controller: TimelineController,
  base: TrimBaseline,
  deltaFlicks: number,
): void {
  base.accumDeltaFlicks += deltaFlicks;
  const origEnd = base.startFlicks + base.durationFlicks;
  if (base.edge === "start") {
    const rawStart = base.startFlicks + base.accumDeltaFlicks;
    const clampedStart = Math.max(0, Math.min(origEnd - base.minFrameFlicks, rawStart));
    const delta = clampedStart - base.startFlicks;
    const nextDur = Math.max(base.minFrameFlicks, origEnd - clampedStart);
    const nextSrcIn = Math.max(0, base.sourceInFlicks + delta);
    controller.trimClip(base.clipId, "left", clampedStart, nextDur, nextSrcIn);
    return;
  }
  const nextDur = Math.max(base.minFrameFlicks, base.durationFlicks + base.accumDeltaFlicks);
  controller.trimClip(base.clipId, "right", base.startFlicks, nextDur, base.sourceInFlicks);
}

function captureTrimBaseline(
  mode: string | undefined,
  model: TimelineViewModel,
  selectedClipId: string | null,
): TrimBaseline | null {
  if ((mode !== "trim-start" && mode !== "trim-end") || selectedClipId === null) return null;
  const loc = findClipLocation(model, selectedClipId);
  if (loc === null || loc.item.kind !== "clip") return null;
  return {
    clipId: loc.item.id,
    edge: mode === "trim-start" ? "start" : "end",
    startFlicks: loc.item.startFlicks,
    durationFlicks: loc.item.durationFlicks,
    sourceInFlicks: loc.item.sourceInFlicks ?? 0,
    minFrameFlicks: Math.max(1, frameDurationFlicks(model)),
    accumDeltaFlicks: 0,
  };
}

export function useMobileTimelineGestures(p: UseMobileTimelineGesturesParams) {
  const machineRef = useRef<TouchGestureMachine | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trimBaseRef = useRef<TrimBaseline | null>(null);
  if (machineRef.current === null) machineRef.current = new TouchGestureMachine();

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const syncModeAttr = useCallback(() => {
    const mode = machineRef.current?.getMode() ?? "idle";
    p.canvasRef.current?.setAttribute("data-gesture-mode", mode);
    if (p.badgeRef.current !== null) p.badgeRef.current.hidden = mode !== "long-press-scrub";
    p.onGestureActiveChange(mode !== "idle");
  }, [p]);

  useEffect(() => {
    const machine = machineRef.current;
    return () => {
      clearLongPress();
      machine?.reset();
    };
  }, [clearLongPress]);

  const toPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => ({
    pointerId: e.pointerId,
    xPx: e.clientX - p.rectRef.current.xPx,
    yPx: e.clientY - p.rectRef.current.yPx,
  });

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    p.measureRect();
    tryCapturePointer(e.currentTarget, e.pointerId);
    const metrics = p.getMetrics();
    const res = machineRef.current?.pointerDown(toPoint(e), p.clips, p.selectedClipId, metrics);
    if (res === undefined) return;
    trimBaseRef.current = captureTrimBaseline(
      machineRef.current?.getMode(),
      p.model,
      p.selectedClipId,
    );
    if (res.event.type === "scrub") {
      p.bridge.seekToFlicks(res.event.flicks);
      syncSliderAria(p.canvasRef.current, res.event.flicks, metrics.durationFlicks);
      p.drawFrame();
    }
    clearLongPress();
    if (res.scheduleLongPress) {
      const epoch = res.epoch;
      longPressTimerRef.current = setTimeout(() => {
        const lp = machineRef.current?.longPressTick(epoch, p.getMetrics());
        if (lp?.type === "long-press-start") syncModeAttr();
      }, LONG_PRESS_MS);
    }
    syncModeAttr();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const metrics = p.getMetrics();
    const ev = machineRef.current?.pointerMove(toPoint(e), metrics);
    if (ev === undefined || ev.type === "none") return;
    clearLongPress();
    if (ev.type === "scrub") {
      p.bridge.seekToFlicks(ev.flicks);
      syncSliderAria(p.canvasRef.current, ev.flicks, metrics.durationFlicks);
      p.drawFrame();
    } else if (ev.type === "pinch") {
      p.onZoomUpdate(ev.zoom, ev.scrollLeftPx);
    } else if (ev.type === "trim" && trimBaseRef.current !== null) {
      applyBaselineTrim(p.controller, trimBaseRef.current, ev.deltaFlicks);
    }
    syncModeAttr();
  };

  const finishPointer = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    clearLongPress();
    trimBaseRef.current = null;
    tryReleasePointer(e.currentTarget, e.pointerId);
    let ev: ReturnType<TouchGestureMachine["pointerUp"]> | undefined;
    if (cancelled) machineRef.current?.pointerCancel();
    else ev = machineRef.current?.pointerUp(e.pointerId, p.getMetrics());
    if (ev?.type === "select") {
      p.onSelectClip(ev.clipId);
      p.bridge.seekToFlicks(ev.flicks);
      syncSliderAria(p.canvasRef.current, ev.flicks, p.model.durationFlicks);
      p.drawFrame();
    }
    syncModeAttr();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const cur = p.bridge.clockReader.getPlayheadFlicks();
    const dur = Math.max(FLICKS_PER_SECOND, p.model.durationFlicks);
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = Math.max(0, cur - FLICKS_PER_SECOND);
    else if (e.key === "ArrowRight") next = Math.min(dur, cur + FLICKS_PER_SECOND);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = dur;
    if (next === null) return;
    e.preventDefault();
    p.bridge.seekToFlicks(next);
    syncSliderAria(p.canvasRef.current, next, dur);
    p.drawFrame();
  };

  return { onPointerDown, onPointerMove, finishPointer, onKeyDown };
}
