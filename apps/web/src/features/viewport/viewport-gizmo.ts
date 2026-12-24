import type { TimelineItemView, TimelineTrackView, TimelineTransformView } from "../timeline/types";
import type { StudioMediaBinItem } from "./types";
import {
  applyGizmoDrag,
  canEditClipOnTrack,
  computeGizmoRect,
  type GizmoBaseSize,
  type GizmoHandle,
  getHandlePoints,
  hitTestGizmo,
  resolveGizmoBaseSize,
  resolveTransform,
} from "./viewport-gizmo-math";

export interface ViewportGizmoOptions {
  readonly canvas: HTMLCanvasElement;
  readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
  readonly onAnnounce: (message: string) => void;
}

interface DragState {
  readonly clipId: string;
  readonly handle: GizmoHandle;
  readonly base: TimelineTransformView;
  readonly baseSize: GizmoBaseSize;
  readonly startPx: { readonly x: number; readonly y: number };
  current: TimelineTransformView;
  guideX: number | null;
  guideY: number | null;
}

/**
 * Plain-TS `<canvas>` overlay for safe zones, snap guides, and transform handles.
 * Zero React commits during pointer drags; commits one undoable edit on pointerup.
 */
export class ViewportGizmoController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly onCommitTransform: ViewportGizmoOptions["onCommitTransform"];
  private readonly onAnnounce: ViewportGizmoOptions["onAnnounce"];
  private track: TimelineTrackView | null = null;
  private item: TimelineItemView | null = null;
  private binItems: readonly StudioMediaBinItem[] = [];
  private drag: DragState | null = null;
  private disposed = false;

  public constructor(options: ViewportGizmoOptions) {
    this.canvas = options.canvas;
    this.ctx = options.canvas.getContext("2d");
    this.onCommitTransform = options.onCommitTransform;
    this.onAnnounce = options.onAnnounce;
    this.canvas.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("keydown", this.handleKeyDown);
    this.draw();
  }

  public updateSelection(
    track: TimelineTrackView | null,
    item: TimelineItemView | null,
    binItems?: readonly StudioMediaBinItem[],
  ): void {
    this.track = track;
    this.item = item;
    if (binItems !== undefined) this.binItems = binItems;
    if (this.drag !== null && this.drag.clipId !== item?.id) this.drag = null;
    this.draw();
  }

  private resolveBin(item: TimelineItemView): StudioMediaBinItem | undefined {
    return (
      this.binItems.find((bin) => bin.id === item.sourceId) ??
      this.binItems.find((bin) => bin.assetId !== undefined && bin.assetId === item.assetId) ??
      this.binItems.find((bin) => bin.title === item.label)
    );
  }

  private baseSizeFor(item: TimelineItemView): GizmoBaseSize {
    return resolveGizmoBaseSize(item, this.resolveBin(item), this.canvas.width, this.canvas.height);
  }

  public dispose(): void {
    this.disposed = true;
    this.drag = null;
    this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("keydown", this.handleKeyDown);
  }

  private toCanvasPoint(event: PointerEvent): { x: number; y: number } {
    const bounds = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / Math.max(1, bounds.width);
    const scaleY = this.canvas.height / Math.max(1, bounds.height);
    return {
      x: (event.clientX - bounds.left) * scaleX,
      y: (event.clientY - bounds.top) * scaleY,
    };
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.disposed || event.button !== 0 || this.item === null) return;
    if (!canEditClipOnTrack(this.track, this.item)) {
      if (this.track?.locked === true || this.track?.hidden === true) {
        this.onAnnounce("Track is locked or hidden.");
      }
      return;
    }
    const point = this.toCanvasPoint(event);
    const base = resolveTransform(this.item);
    const baseSize = this.baseSizeFor(this.item);
    const rect = computeGizmoRect(base, this.canvas.width, this.canvas.height, baseSize);
    const handle = hitTestGizmo(rect, point.x, point.y);
    if (handle === null) return;
    event.preventDefault();
    this.drag = {
      clipId: this.item.id,
      handle,
      base,
      baseSize,
      startPx: point,
      current: base,
      guideX: null,
      guideY: null,
    };
    this.draw();
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.drag === null) return;
    const result = applyGizmoDrag({
      handle: this.drag.handle,
      base: this.drag.base,
      startPx: this.drag.startPx,
      currentPx: this.toCanvasPoint(event),
      widthPx: this.canvas.width,
      heightPx: this.canvas.height,
      baseWidthPx: this.drag.baseSize.widthPx,
      baseHeightPx: this.drag.baseSize.heightPx,
    });
    this.drag.current = result.transform;
    this.drag.guideX = result.guideX;
    this.drag.guideY = result.guideY;
    this.draw();
  };

  private readonly handlePointerUp = (): void => {
    if (this.drag === null) return;
    const finished = this.drag;
    this.drag = null;
    this.draw();
    this.onCommitTransform(finished.clipId, finished.current);
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || this.drag === null) return;
    this.drag = null;
    this.draw();
    this.onAnnounce("Transform cancelled.");
  };

  private draw(): void {
    const ctx = this.ctx;
    if (ctx === null) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (this.item === null || !canEditClipOnTrack(this.track, this.item)) return;
    // Guides appear only while editing a visual clip, keeping the clean preview uncluttered.
    this.drawSafeZones(ctx, w, h);
    if (this.drag?.guideX != null || this.drag?.guideY != null) {
      this.drawGuides(ctx, w, h, this.drag.guideX, this.drag.guideY);
    }
    const transform = this.drag?.current ?? resolveTransform(this.item);
    const baseSize = this.drag?.baseSize ?? this.baseSizeFor(this.item);
    this.drawBoxAndHandles(ctx, computeGizmoRect(transform, w, h, baseSize));
  }

  private drawSafeZones(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
    ctx.restore();
  }

  private drawGuides(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    gx: number | null,
    gy: number | null,
  ): void {
    ctx.save();
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 1.5;
    if (gx !== null) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    if (gy !== null) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBoxAndHandles(
    ctx: CanvasRenderingContext2D,
    rect: ReturnType<typeof computeGizmoRect>,
  ): void {
    ctx.save();
    ctx.translate(rect.cx, rect.cy);
    ctx.rotate(rect.rotationRad);
    ctx.strokeStyle = "#4300db";
    ctx.lineWidth = 2;
    ctx.strokeRect(-rect.width * 0.5, -rect.height * 0.5, rect.width, rect.height);
    ctx.restore();

    const handles = getHandlePoints(rect);
    ctx.save();
    ctx.fillStyle = "#f6f0e6";
    ctx.strokeStyle = "#4300db";
    ctx.lineWidth = 2;
    for (const key of ["nw", "ne", "sw", "se", "rotate"] as const) {
      const pt = handles[key];
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}
