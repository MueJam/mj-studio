"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import { resolveClipLabel, type StudioCopy } from "../runtime-bridge/studio-copy";
import { drawTouchSpikeCanvas, hitTestSpikeClip, spikeXToFlicks } from "./touch-spike-canvas";
import { TouchSpikeControls, TouchSpikeHeader } from "./touch-spike-controls";
import type { TouchSpikeState } from "./touch-spike-model";

export interface TouchSpikeTimelineProps {
  readonly copy: StudioCopy;
  readonly state: TouchSpikeState;
  readonly onSelectClip: (clipId: string) => void;
  readonly onScrubSec: (seconds: number) => void;
  readonly onTrimEdge: (edge: "start" | "end", deltaFlicks: number) => void;
  readonly onZoom: (factor: number) => void;
}

export function TouchSpikeTimeline({
  copy,
  state,
  onSelectClip,
  onScrubSec,
  onTrimEdge,
  onZoom,
}: TouchSpikeTimelineProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const render = () =>
      drawTouchSpikeCanvas(canvas, state, (clip) => resolveClipLabel(copy, clip.id, clip.label));
    render();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(render);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [copy, state]);

  function seekFromPointer(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const rect = event.currentTarget.getBoundingClientRect();
    const flicks = spikeXToFlicks(event.clientX - rect.left, rect.width, state);
    onScrubSec(flicks / FLICKS_PER_SECOND);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>): void {
    draggingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in headless tests may not have an active pointer ID.
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const hit = hitTestSpikeClip(event.clientX - rect.left, rect.width, state);
    if (hit !== null) onSelectClip(hit.id);
    seekFromPointer(event);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>): void {
    if (!draggingRef.current) return;
    seekFromPointer(event);
  }

  function handlePointerUp(): void {
    draggingRef.current = false;
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-paper-raised p-3">
      <TouchSpikeHeader copy={copy} state={state} onZoom={onZoom} />
      <canvas
        ref={canvasRef}
        dir="ltr"
        data-testid="spike-canvas"
        className="block h-28 w-full touch-none rounded-md border border-border-subtle bg-paper-deep"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
      <input
        type="range"
        dir="ltr"
        aria-label={copy.playheadLabel}
        data-testid="spike-scrub"
        className="h-11 w-full cursor-pointer accent-iris"
        min={0}
        max={state.durationFlicks / FLICKS_PER_SECOND}
        step={1 / 30}
        value={state.playheadFlicks / FLICKS_PER_SECOND}
        onChange={(e) => onScrubSec(Number(e.target.value))}
      />
      <TouchSpikeControls
        copy={copy}
        state={state}
        onSelectClip={onSelectClip}
        onTrimEdge={onTrimEdge}
      />
    </section>
  );
}
