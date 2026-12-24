import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { canvasXToFlicks, formatSmpteTimecode } from "./time-format";
import type { TimelineViewModel } from "./types";

export interface TimecodeDomState {
  lastAriaFlicks: number;
  lastAriaSyncMs: number;
  lastTimecodeText: string;
}

export function createTimecodeDomState(): TimecodeDomState {
  return { lastAriaFlicks: -1, lastAriaSyncMs: 0, lastTimecodeText: "" };
}

export function updateTimecodeDom(
  state: TimecodeDomState,
  canvas: HTMLCanvasElement,
  timecodeEl: HTMLElement | null,
  playheadFlicks: number,
  model: TimelineViewModel,
): void {
  const text = formatSmpteTimecode(playheadFlicks, model.fpsNum, model.fpsDen);
  if (timecodeEl !== null && text !== state.lastTimecodeText) {
    timecodeEl.textContent = text;
    state.lastTimecodeText = text;
  }
  const clampedAria = Math.min(Math.max(0, playheadFlicks), model.durationFlicks);
  if (clampedAria === state.lastAriaFlicks) return;
  const nowMs = typeof performance !== "undefined" ? performance.now() : 0;
  const isLargeJump = Math.abs(clampedAria - state.lastAriaFlicks) >= FLICKS_PER_SECOND / 4;
  if (state.lastAriaFlicks < 0 || isLargeJump || nowMs - state.lastAriaSyncMs >= 250) {
    canvas.setAttribute("aria-valuenow", String(clampedAria));
    canvas.setAttribute("aria-valuetext", text);
    state.lastAriaFlicks = clampedAria;
    state.lastAriaSyncMs = nowMs;
  }
}

export function localPointerPoint(
  canvas: HTMLCanvasElement,
  event: Pick<MouseEvent, "clientX" | "clientY">,
): { readonly x: number; readonly y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

export function canvasFlicksAtX(
  x: number,
  zoomPxPerSec: number,
  scrollLeftPx: number,
  durationFlicks: number,
): number {
  return canvasXToFlicks(x, zoomPxPerSec, scrollLeftPx, durationFlicks);
}

export function canvasMaxScrollPx(
  model: TimelineViewModel,
  widthPx: number,
  zoomPxPerSec: number,
): number {
  const contentWidth = (model.durationFlicks / FLICKS_PER_SECOND) * Math.max(1, zoomPxPerSec);
  // Keep ~35% of the viewport available past the end so pointer-anchored zoom and edge trims
  // never lose their reference position just because the timeline is only slightly wider.
  return Math.max(0, contentWidth - Math.max(1, widthPx) * 0.35);
}

export function captureCanvasPointer(canvas: HTMLCanvasElement, pointerId: number): void {
  try {
    canvas.setPointerCapture(pointerId);
  } catch {
    // Pointer capture unavailable in synthetic test events.
  }
}

export function releaseCanvasPointer(canvas: HTMLCanvasElement, event: PointerEvent): void {
  try {
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  } catch {
    // Synthetic events may not have pointer capture.
  }
}

export function setCanvasScrubbing(canvas: HTMLCanvasElement, active: boolean): void {
  if (active) canvas.dataset.scrubbing = "true";
  else delete canvas.dataset.scrubbing;
}
