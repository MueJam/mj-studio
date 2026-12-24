import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import {
  readTimelinePalette,
  renderPlayheadOverlay,
  renderStaticTimeline,
  timelineHeightPx,
} from "./canvas-renderer";
import { flicksToCanvasX } from "./time-format";
import { subscribeArtworkReady } from "./timeline-artwork-cache";
import {
  canvasFlicksAtX,
  canvasMaxScrollPx,
  captureCanvasPointer,
  createTimecodeDomState,
  localPointerPoint,
  releaseCanvasPointer,
  setCanvasScrubbing,
  type TimecodeDomState,
  updateTimecodeDom,
} from "./timeline-canvas-helpers";
import { resolveHoverCursor, type TimelineCursor } from "./timeline-cursor";
import {
  buildDragContext,
  commitDragCallbacks,
  computeMovePreview,
  computeTrimPreview,
  type DragState,
  isScrubTarget,
  quantizeScrubFlicks,
} from "./timeline-drag";
import { buildDragStart } from "./timeline-drag-start";
import { hitTestClip } from "./timeline-geometry";
import { computePanScroll, computePointerZoom } from "./timeline-wheel";
import {
  TIMELINE_RULER_HEIGHT_PX,
  type TimelineInteractionCallbacks,
  type TimelinePalette,
  type TimelineRenderOptions,
  type TimelineViewModel,
} from "./types";

export interface CanvasTimelineEngineOptions {
  readonly canvas: HTMLCanvasElement;
  readonly timecodeEl: HTMLElement | null;
  readonly clockReader: IAudioClockReader;
  readonly model: TimelineViewModel;
  readonly renderOptions: TimelineRenderOptions;
  readonly callbacks: TimelineInteractionCallbacks;
}

/** Plain-TS rAF timeline renderer over T-016's SAB Atomica clock: mouse-drag scrub & canvas previews. */
export class CanvasTimelineEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly backing: HTMLCanvasElement;
  private readonly backingCtx: CanvasRenderingContext2D | null;
  private readonly timecodeEl: HTMLElement | null;
  private readonly clockReader: IAudioClockReader;
  private readonly callbacks: TimelineInteractionCallbacks;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly unsubscribeArtwork: () => void;

  private model: TimelineViewModel;
  private options: TimelineRenderOptions;
  private palette: TimelinePalette;
  private widthPx = 0;
  private heightPx = 0;
  private scrollLeftPx = 0;
  private drag: DragState | null = null;
  private scrubPointerId: number | null = null;
  private dragPreview: TimelineRenderOptions["dragPreview"] = null;
  private snapGuideFlicks: number | null = null;
  private staticDirty = true;
  private wheelZoomPxPerSec: number | null = null;
  private lastPlayheadFlicks = -1;
  private readonly timecodeState: TimecodeDomState = createTimecodeDomState();
  private rafId: number | null = null;
  private disposed = false;

  public constructor(init: CanvasTimelineEngineOptions) {
    this.canvas = init.canvas;
    this.ctx = init.canvas.getContext("2d");
    this.backing = document.createElement("canvas");
    this.backingCtx = this.backing.getContext("2d");
    this.timecodeEl = init.timecodeEl;
    this.clockReader = init.clockReader;
    this.callbacks = init.callbacks;
    this.model = init.model;
    this.options = init.renderOptions;
    this.scrollLeftPx = init.renderOptions.scrollLeftPx;
    this.palette = readTimelinePalette(init.canvas);

    this.resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            this.syncSize();
          })
        : null;
    if (this.canvas.parentElement !== null) {
      this.resizeObserver?.observe(this.canvas.parentElement);
    }
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("pointercancel", this.onPointerCancel);
    this.canvas.addEventListener("pointerleave", this.onPointerLeave);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.unsubscribeArtwork = subscribeArtworkReady(() => {
      this.staticDirty = true;
    });
    this.syncSize();
    this.scheduleNextFrame();
  }

  public updateModel(model: TimelineViewModel): void {
    this.model = model;
    this.scrollLeftPx = Math.min(
      this.scrollLeftPx,
      canvasMaxScrollPx(this.model, this.widthPx, this.options.zoomPxPerSec),
    );
    this.syncSize();
    this.staticDirty = true;
  }

  public updateOptions(options: TimelineRenderOptions): void {
    const zoomChanged = options.zoomPxPerSec !== this.options.zoomPxPerSec;
    this.options = options;
    if (zoomChanged) this.wheelZoomPxPerSec = null;
    if (this.drag === null && this.scrubPointerId === null) {
      this.scrollLeftPx = options.scrollLeftPx;
    }
    this.scrollLeftPx = Math.min(
      this.scrollLeftPx,
      canvasMaxScrollPx(this.model, this.widthPx, this.options.zoomPxPerSec),
    );
    this.canvas.dataset.scrollLeft = String(Math.round(this.scrollLeftPx));
    this.staticDirty = true;
  }

  public refreshPalette(): void {
    this.palette = readTimelinePalette(this.canvas);
    this.staticDirty = true;
  }

  public cancelDrag(): void {
    this.scrubPointerId = null;
    this.setScrubActive(false);
    if (this.drag === null) return;
    this.drag = null;
    this.dragPreview = null;
    this.snapGuideFlicks = null;
    this.staticDirty = true;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.scrubPointerId = null;
    this.setScrubActive(false);
    this.resizeObserver?.disconnect();
    this.unsubscribeArtwork();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerCancel);
    this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
    this.canvas.removeEventListener("wheel", this.onWheel);
  }

  private setCursor(mode: TimelineCursor): void {
    if (this.canvas.dataset.cursor !== mode) this.canvas.dataset.cursor = mode;
  }

  private updateHoverCursor(x: number, y: number): void {
    this.setCursor(
      resolveHoverCursor({
        model: this.model,
        x,
        y,
        zoomPxPerSec: this.options.zoomPxPerSec,
        scrollLeftPx: this.scrollLeftPx,
        playheadX: this.playheadX(),
      }),
    );
  }

  private readonly onPointerLeave = (): void => {
    if (this.drag === null && this.scrubPointerId === null) this.setCursor("default");
  };

  private syncSize(): void {
    const parent = this.canvas.parentElement;
    const nextW = Math.max(1, Math.floor(parent?.clientWidth ?? this.canvas.clientWidth));
    const nextH = Math.max(1, Math.floor(timelineHeightPx(this.model)));
    if (nextW === this.widthPx && nextH === this.heightPx) return;
    this.widthPx = nextW;
    this.heightPx = nextH;
    this.canvas.width = nextW;
    this.canvas.height = nextH;
    this.backing.width = nextW;
    this.backing.height = nextH;
    this.scrollLeftPx = Math.min(
      this.scrollLeftPx,
      canvasMaxScrollPx(this.model, this.widthPx, this.options.zoomPxPerSec),
    );
    this.staticDirty = true;
  }

  private seekFromPointerX(x: number): void {
    const raw = canvasFlicksAtX(
      x,
      this.options.zoomPxPerSec,
      this.scrollLeftPx,
      this.model.durationFlicks,
    );
    this.callbacks.onSeekFlicks(quantizeScrubFlicks(raw, this.model, this.model.durationFlicks));
  }

  private playheadX(): number {
    return flicksToCanvasX(
      this.clockReader.getPlayheadFlicks(),
      this.options.zoomPxPerSec,
      this.scrollLeftPx,
    );
  }

  private setScrubActive(active: boolean): void {
    setCanvasScrubbing(this.canvas, active);
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.disposed || event.button !== 0) return;
    const { x, y } = localPointerPoint(this.canvas, event);
    if (isScrubTarget(y, x, this.playheadX(), TIMELINE_RULER_HEIGHT_PX)) {
      event.preventDefault();
      this.scrubPointerId = event.pointerId;
      this.setCursor("ew");
      this.setScrubActive(true);
      captureCanvasPointer(this.canvas, event.pointerId);
      this.seekFromPointerX(x);
      return;
    }
    const flicks = canvasFlicksAtX(
      x,
      this.options.zoomPxPerSec,
      this.scrollLeftPx,
      this.model.durationFlicks,
    );
    const hit = hitTestClip({
      model: this.model,
      x,
      y,
      zoomPxPerSec: this.options.zoomPxPerSec,
      scrollLeftPx: this.scrollLeftPx,
    });
    if (hit === null) {
      event.preventDefault();
      this.callbacks.onSelectClip(null);
      this.callbacks.onSeekFlicks(flicks);
      return;
    }
    event.preventDefault();
    this.callbacks.onSelectClip(hit.item.id);
    if (hit.item.kind !== "clip" || hit.track.locked === true) return;
    this.beginDrag(hit, flicks, event.pointerId);
  };

  private beginDrag(
    hit: NonNullable<ReturnType<typeof hitTestClip>>,
    flicks: number,
    pointerId: number,
  ): void {
    const start = buildDragStart(hit, flicks);
    this.drag = start.drag;
    this.dragPreview = start.preview;
    this.snapGuideFlicks = null;
    this.staticDirty = true;
    this.setCursor(start.cursor);
    captureCanvasPointer(this.canvas, pointerId);
  }

  private dragContext(x: number, y: number, drag: DragState) {
    return buildDragContext({
      model: this.model,
      options: this.options,
      playheadFlicks: this.clockReader.getPlayheadFlicks(),
      scrollLeftPx: this.scrollLeftPx,
      drag,
      x,
      y,
      flicksAtPointer: canvasFlicksAtX(
        x,
        this.options.zoomPxPerSec,
        this.scrollLeftPx,
        this.model.durationFlicks,
      ),
    });
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.disposed) return;
    const { x, y } = localPointerPoint(this.canvas, event);
    if (this.scrubPointerId !== null) {
      event.preventDefault();
      this.seekFromPointerX(x);
      return;
    }
    const drag = this.drag;
    if (drag === null) {
      this.updateHoverCursor(x, y);
      return;
    }
    event.preventDefault();
    const context = this.dragContext(x, y, drag);
    const result =
      drag.kind === "move"
        ? computeMovePreview(drag, context)
        : computeTrimPreview(drag, context, drag.kind);
    this.dragPreview = result.preview;
    this.snapGuideFlicks = result.guideFlicks;
    this.staticDirty = true;
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.disposed) return;
    if (this.scrubPointerId !== null) {
      event.preventDefault();
      releaseCanvasPointer(this.canvas, event);
      this.scrubPointerId = null;
      this.setScrubActive(false);
      const point = localPointerPoint(this.canvas, event);
      this.updateHoverCursor(point.x, point.y);
      return;
    }
    const drag = this.drag;
    if (drag === null) return;
    event.preventDefault();
    releaseCanvasPointer(this.canvas, event);
    this.drag = null;
    this.dragPreview = null;
    this.snapGuideFlicks = null;
    this.staticDirty = true;
    const point = localPointerPoint(this.canvas, event);
    this.updateHoverCursor(point.x, point.y);
    commitDragCallbacks(drag, this.callbacks);
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    releaseCanvasPointer(this.canvas, event);
    this.cancelDrag();
    this.setCursor("default");
  };

  private wheelContext() {
    return {
      canvas: this.canvas,
      model: this.model,
      widthPx: this.widthPx,
      scrollLeftPx: this.scrollLeftPx,
      zoomPxPerSec: this.options.zoomPxPerSec,
      wheelZoomPxPerSec: this.wheelZoomPxPerSec,
    };
  }

  private commitScroll(nextScroll: number, zoomPxPerSec?: number): void {
    this.scrollLeftPx = nextScroll;
    this.canvas.dataset.scrollLeft = String(Math.round(nextScroll * 100) / 100);
    if (zoomPxPerSec !== undefined) this.wheelZoomPxPerSec = zoomPxPerSec;
    this.staticDirty = true;
  }

  private readonly onWheel = (event: WheelEvent): void => {
    if (this.disposed) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const next = computePointerZoom(this.wheelContext(), event);
      if (next === null) return;
      this.commitScroll(next.nextScroll, next.nextZoom);
      this.callbacks.onZoomAtPointer?.(next.nextZoom, next.nextScroll);
      return;
    }
    const nextScroll = computePanScroll(this.wheelContext(), event);
    if (nextScroll === null) return;
    event.preventDefault();
    this.commitScroll(nextScroll);
    this.callbacks.onScrollChange?.(nextScroll);
  };

  private renderTick(): void {
    if (this.disposed) return;
    const playheadFlicks = this.clockReader.getPlayheadFlicks();
    updateTimecodeDom(this.timecodeState, this.canvas, this.timecodeEl, playheadFlicks, this.model);
    if (this.widthPx <= 0 || this.heightPx <= 0 || this.ctx === null || this.backingCtx === null) {
      return;
    }
    if (!this.staticDirty && playheadFlicks === this.lastPlayheadFlicks) return;
    const effective: TimelineRenderOptions = {
      ...this.options,
      scrollLeftPx: this.scrollLeftPx,
      dragPreview: this.dragPreview,
      snapGuideFlicks: this.snapGuideFlicks,
    };
    if (this.staticDirty) {
      renderStaticTimeline(
        this.backingCtx,
        this.widthPx,
        this.heightPx,
        this.model,
        effective,
        this.palette,
      );
      this.staticDirty = false;
    }
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(this.backing, 0, 0);
    renderPlayheadOverlay(
      this.ctx,
      this.widthPx,
      this.heightPx,
      playheadFlicks,
      effective,
      this.palette,
    );
    this.lastPlayheadFlicks = playheadFlicks;
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => {
      this.renderTick();
      this.scheduleNextFrame();
    });
  }
}
