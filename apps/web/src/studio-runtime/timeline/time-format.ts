import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { TIMELINE_LABEL_COL_WIDTH_PX } from "./types";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

const FLICKS_PER_SECOND_BIGINT = BigInt(FLICKS_PER_SECOND);

/**
 * Formats non-negative Flicks as tabular SMPTE NDF `HH:MM:SS:FF`.
 * Uses exact `BigInt` frame division so NTSC rates (`30000/1001`, `24000/1001`) stay exact.
 */
export function formatSmpteTimecode(flicks: number, fpsNum: number, fpsDen: number): string {
  const safeFlicks = Number.isFinite(flicks) ? Math.max(0, Math.round(flicks)) : 0;
  const num = Math.max(1, Math.round(fpsNum));
  const den = Math.max(1, Math.round(fpsDen));
  const nominalFps = Math.max(1, Math.round(num / den));
  const totalFrames = Number(
    (BigInt(safeFlicks) * BigInt(num)) / (FLICKS_PER_SECOND_BIGINT * BigInt(den)),
  );
  const frames = totalFrames % nominalFps;
  const totalSeconds = Math.floor(totalFrames / nominalFps);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const hours = Math.floor(totalSeconds / 3600);
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}:${pad2(frames)}`;
}

/** Converts timeline Flicks into canvas X pixel coordinate inside the track lane area. */
export function flicksToCanvasX(
  flicks: number,
  zoomPxPerSec: number,
  scrollLeftPx: number,
): number {
  return (flicks / FLICKS_PER_SECOND) * zoomPxPerSec - scrollLeftPx + TIMELINE_LABEL_COL_WIDTH_PX;
}

/** Converts pointer X relative to the timeline canvas into clamped non-negative Flicks. */
export function canvasXToFlicks(
  canvasX: number,
  zoomPxPerSec: number,
  scrollLeftPx: number,
  durationFlicks: number,
): number {
  const laneX = Math.max(0, canvasX - TIMELINE_LABEL_COL_WIDTH_PX + scrollLeftPx);
  const safeZoom = Math.max(1, zoomPxPerSec);
  const rawFlicks = Math.round((laneX / safeZoom) * FLICKS_PER_SECOND);
  return Math.min(Math.max(0, rawFlicks), Math.max(0, durationFlicks));
}

const RULER_STEP_CANDIDATES_SEC = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600] as const;
const MIN_RULER_LABEL_SPACING_PX = 96;

/** Returns a clean tick interval so SMPTE labels never collide at any continuous zoom level. */
export function pickRulerStepSeconds(zoomPxPerSec: number): number {
  const safeZoom = Math.max(1, zoomPxPerSec);
  for (const step of RULER_STEP_CANDIDATES_SEC) {
    if (step * safeZoom >= MIN_RULER_LABEL_SPACING_PX) return step;
  }
  return RULER_STEP_CANDIDATES_SEC[RULER_STEP_CANDIDATES_SEC.length - 1] ?? 600;
}
