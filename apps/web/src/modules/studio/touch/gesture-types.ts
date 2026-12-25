export const TRIM_HANDLE_HIT_PX = 44;
export const LONG_PRESS_MS = 320;
export const LONG_PRESS_SLOP_PX = 8;
export const MIN_MOBILE_ZOOM = 0.25;
export const MAX_MOBILE_ZOOM = 8;
export const MAX_MOBILE_DPR = 2;
export const DEFAULT_MOBILE_PX_PER_SEC = 48;
export const MOBILE_RULER_HEIGHT_PX = 24;
export const MOBILE_LANE_HEIGHT_PX = 44;
export const LONG_PRESS_SCRUB_RATIO = 0.5;

export interface TouchPoint {
  readonly pointerId: number;
  readonly xPx: number;
  readonly yPx: number;
}

export type TouchGestureMode =
  | "idle"
  | "pending"
  | "playhead-drag"
  | "long-press-scrub"
  | "trim-start"
  | "trim-end"
  | "pinch-zoom";

export interface TouchTimelineMetrics {
  readonly widthPx: number;
  readonly scrollLeftPx: number;
  readonly zoom: number;
  readonly durationFlicks: number;
  readonly pxPerSec: number;
}

export interface TouchClipBounds {
  readonly clipId: string;
  readonly trackIndex: number;
  readonly startFlicks: number;
  readonly durationFlicks: number;
}

export type HitTarget = "trim-start" | "trim-end" | "body";

export interface TouchHitResult {
  readonly clipId: string;
  readonly target: HitTarget;
}

export type TouchGestureEvent =
  | { readonly type: "none" }
  | { readonly type: "select"; readonly clipId: string; readonly flicks: number }
  | { readonly type: "scrub"; readonly flicks: number; readonly fine: boolean }
  | {
      readonly type: "trim";
      readonly clipId: string;
      readonly edge: "start" | "end";
      readonly deltaFlicks: number;
    }
  | { readonly type: "pinch"; readonly zoom: number; readonly scrollLeftPx: number }
  | { readonly type: "long-press-start"; readonly flicks: number };
