import {
  computePinchZoom,
  deltaPxToFlicks,
  hitTestClipAndTrim,
  pointDistance,
  xToFlicksLtr,
} from "./gesture-math";
import {
  LONG_PRESS_SCRUB_RATIO,
  LONG_PRESS_SLOP_PX,
  type TouchClipBounds,
  type TouchGestureEvent,
  type TouchGestureMode,
  type TouchPoint,
  type TouchTimelineMetrics,
} from "./gesture-types";

/**
 * Pure deterministic touch gesture state machine with monotonic `epoch` so stale
 * long-press timers can never hijack a newer gesture or pinch zoom.
 */
export class TouchGestureMachine {
  private readonly pointers = new Map<number, TouchPoint>();
  private mode: TouchGestureMode = "idle";
  private epoch = 0;
  private primaryId: number | null = null;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private activeClipId: string | null = null;
  private pinchInitZoom = 1;
  private pinchInitDist = 1;

  public getMode(): TouchGestureMode {
    return this.mode;
  }

  public getEpoch(): number {
    return this.epoch;
  }

  public isGestureActive(): boolean {
    return this.mode !== "idle";
  }

  public pointerDown(
    point: TouchPoint,
    clips: readonly TouchClipBounds[],
    selectedClipId: string | null,
    metrics: TouchTimelineMetrics,
  ): {
    readonly event: TouchGestureEvent;
    readonly scheduleLongPress: boolean;
    readonly epoch: number;
  } {
    this.pointers.set(point.pointerId, point);
    this.epoch += 1;

    if (this.pointers.size >= 2) {
      const [a, b] = Array.from(this.pointers.values());
      if (a !== undefined && b !== undefined) {
        this.mode = "pinch-zoom";
        this.pinchInitZoom = metrics.zoom;
        this.pinchInitDist = Math.max(1, pointDistance(a, b));
        return { event: { type: "none" }, scheduleLongPress: false, epoch: this.epoch };
      }
    }

    this.primaryId = point.pointerId;
    this.startX = point.xPx;
    this.startY = point.yPx;
    this.lastX = point.xPx;
    const hit = hitTestClipAndTrim(point.xPx, point.yPx, clips, selectedClipId, metrics);

    if (hit !== null && (hit.target === "trim-start" || hit.target === "trim-end")) {
      this.mode = hit.target;
      this.activeClipId = hit.clipId;
      return { event: { type: "none" }, scheduleLongPress: false, epoch: this.epoch };
    }

    if (hit !== null) {
      this.mode = "pending";
      this.activeClipId = hit.clipId;
      return { event: { type: "none" }, scheduleLongPress: true, epoch: this.epoch };
    }

    this.mode = "playhead-drag";
    this.activeClipId = null;
    const flicks = xToFlicksLtr(point.xPx, metrics);
    return {
      event: { type: "scrub", flicks, fine: false },
      scheduleLongPress: false,
      epoch: this.epoch,
    };
  }

  /** Called by external `setTimeout(LONG_PRESS_MS)`; ignores stale epochs safely. */
  public longPressTick(epoch: number, metrics: TouchTimelineMetrics): TouchGestureEvent {
    if (epoch !== this.epoch || this.mode !== "pending") return { type: "none" };
    this.mode = "long-press-scrub";
    return { type: "long-press-start", flicks: xToFlicksLtr(this.lastX, metrics) };
  }

  private movePinch(metrics: TouchTimelineMetrics): TouchGestureEvent {
    const [a, b] = Array.from(this.pointers.values());
    if (a === undefined || b === undefined) return { type: "none" };
    const midX = (a.xPx + b.xPx) / 2;
    const dist = pointDistance(a, b);
    const next = computePinchZoom(this.pinchInitZoom, this.pinchInitDist, dist, midX, metrics);
    return { type: "pinch", zoom: next.zoom, scrollLeftPx: next.scrollLeftPx };
  }

  private moveTrim(dx: number, metrics: TouchTimelineMetrics): TouchGestureEvent {
    if (this.activeClipId === null || dx === 0) return { type: "none" };
    const edge = this.mode === "trim-start" ? "start" : "end";
    return {
      type: "trim",
      clipId: this.activeClipId,
      edge,
      deltaFlicks: deltaPxToFlicks(dx, metrics),
    };
  }

  private movePrimary(
    point: TouchPoint,
    dx: number,
    metrics: TouchTimelineMetrics,
  ): TouchGestureEvent {
    if (this.mode === "trim-start" || this.mode === "trim-end") return this.moveTrim(dx, metrics);
    if (this.mode === "pending") {
      if (Math.hypot(point.xPx - this.startX, point.yPx - this.startY) <= LONG_PRESS_SLOP_PX) {
        return { type: "none" };
      }
      this.epoch += 1;
      this.mode = "playhead-drag";
    }
    if (this.mode === "long-press-scrub") {
      const fineX = this.startX + (point.xPx - this.startX) * LONG_PRESS_SCRUB_RATIO;
      return { type: "scrub", flicks: xToFlicksLtr(fineX, metrics), fine: true };
    }
    if (this.mode === "playhead-drag") {
      return { type: "scrub", flicks: xToFlicksLtr(point.xPx, metrics), fine: false };
    }
    return { type: "none" };
  }

  public pointerMove(point: TouchPoint, metrics: TouchTimelineMetrics): TouchGestureEvent {
    if (!this.pointers.has(point.pointerId)) return { type: "none" };
    this.pointers.set(point.pointerId, point);
    if (this.mode === "pinch-zoom" && this.pointers.size >= 2) return this.movePinch(metrics);
    if (point.pointerId !== this.primaryId) return { type: "none" };
    const dx = point.xPx - this.lastX;
    this.lastX = point.xPx;
    return this.movePrimary(point, dx, metrics);
  }

  public pointerUp(pointerId: number, metrics: TouchTimelineMetrics): TouchGestureEvent {
    if (!this.pointers.has(pointerId)) return { type: "none" };
    let result: TouchGestureEvent = { type: "none" };
    if (this.mode === "pending" && pointerId === this.primaryId && this.activeClipId !== null) {
      result = {
        type: "select",
        clipId: this.activeClipId,
        flicks: xToFlicksLtr(this.lastX, metrics),
      };
    }
    this.pointers.delete(pointerId);
    if (this.pointers.size === 0) this.reset();
    return result;
  }

  public pointerCancel(): void {
    this.reset();
  }

  public reset(): void {
    this.pointers.clear();
    this.mode = "idle";
    this.epoch += 1;
    this.primaryId = null;
    this.activeClipId = null;
  }
}
