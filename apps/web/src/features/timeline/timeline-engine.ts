import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import {
  readTimelinePalette,
  renderPlayheadOverlay,
  renderStaticTimeline,
} from "./canvas-renderer";
import { formatSmpteTimecode } from "./time-format";
import type { TimelinePalette, TimelineRenderOptions, TimelineViewModel } from "./types";

export interface CanvasTimelineEngineOptions {
  readonly canvas: HTMLCanvasElement;
  readonly timecodeEl: HTMLElement | null;
  readonly clockReader: IAudioClockReader;
  readonly model: TimelineViewModel;
  readonly renderOptions: TimelineRenderOptions;
}

/**
 * Plain-TS rAF timeline renderer reading `T-016`'s SAB `Atomics` clock directly.
 * Triggers **0 React re-renders/s** during 60 fps playback, skips idle repaints when paused,
 * and guards zero-size backing-canvas blits against `InvalidStateError`.
 */
export class CanvasTimelineEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly backing: HTMLCanvasElement;
  private readonly backingCtx: CanvasRenderingContext2D | null;
  private readonly timecodeEl: HTMLElement | null;
  private readonly clockReader: IAudioClockReader;
  private readonly resizeObserver: ResizeObserver | null;

  private model: TimelineViewModel;
  private options: TimelineRenderOptions;
  private palette: TimelinePalette;
  private widthPx = 0;
  private heightPx = 0;
  private dpr = 1;
  private staticDirty = true;
  private lastPlayheadFlicks = -1;
  private lastAriaFlicks = -1;
  private lastAriaSyncMs = 0;
  private lastTimecodeText = "";
  private rafId: number | null = null;
  private disposed = false;

  public constructor(init: CanvasTimelineEngineOptions) {
    this.canvas = init.canvas;
    this.ctx = init.canvas.getContext("2d");
    this.backing = document.createElement("canvas");
    this.backingCtx = this.backing.getContext("2d");
    this.timecodeEl = init.timecodeEl;
    this.clockReader = init.clockReader;
    this.model = init.model;
    this.options = init.renderOptions;
    this.palette = readTimelinePalette(init.canvas);

    this.resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            this.syncSize();
          })
        : null;
    this.resizeObserver?.observe(this.canvas);
    this.syncSize();
    this.scheduleNextFrame();
  }

  public updateModel(model: TimelineViewModel): void {
    this.model = model;
    this.staticDirty = true;
  }

  public updateOptions(options: TimelineRenderOptions): void {
    this.options = options;
    this.staticDirty = true;
  }

  public refreshPalette(): void {
    this.palette = readTimelinePalette(this.canvas);
    this.staticDirty = true;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
  }

  private syncSize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const nextW = Math.floor(rect.width);
    const nextH = Math.floor(rect.height);
    const nextDpr = Math.max(1, window.devicePixelRatio || 1);
    if (nextW === this.widthPx && nextH === this.heightPx && nextDpr === this.dpr) return;
    this.widthPx = nextW;
    this.heightPx = nextH;
    this.dpr = nextDpr;
    if (nextW <= 0 || nextH <= 0) return;

    const scaledW = Math.round(nextW * nextDpr);
    const scaledH = Math.round(nextH * nextDpr);
    this.canvas.width = scaledW;
    this.canvas.height = scaledH;
    this.backing.width = scaledW;
    this.backing.height = scaledH;
    this.staticDirty = true;
  }

  private renderTick(): void {
    if (this.disposed) return;
    const playheadFlicks = this.clockReader.getPlayheadFlicks();
    this.updateTimecodeNode(playheadFlicks);

    // Guard zero-size backing-canvas blits (prevents InvalidStateError before ResizeObserver settles).
    if (this.widthPx <= 0 || this.heightPx <= 0 || this.ctx === null || this.backingCtx === null) {
      return;
    }
    // Skip idle repaints when paused and nothing visual changed.
    if (!this.staticDirty && playheadFlicks === this.lastPlayheadFlicks) return;

    if (this.staticDirty) {
      this.backingCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      renderStaticTimeline(
        this.backingCtx,
        this.widthPx,
        this.heightPx,
        this.model,
        this.options,
        this.palette,
      );
      this.staticDirty = false;
    }

    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(this.backing, 0, 0);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    renderPlayheadOverlay(
      this.ctx,
      this.widthPx,
      this.heightPx,
      playheadFlicks,
      this.options,
      this.palette,
    );
    this.lastPlayheadFlicks = playheadFlicks;
  }

  private updateTimecodeNode(playheadFlicks: number): void {
    const text = formatSmpteTimecode(playheadFlicks, this.model.fpsNum, this.model.fpsDen);
    if (this.timecodeEl !== null && text !== this.lastTimecodeText) {
      this.timecodeEl.textContent = text;
      this.lastTimecodeText = text;
    }
    const clampedAria = Math.min(Math.max(0, playheadFlicks), this.model.durationFlicks);
    if (clampedAria === this.lastAriaFlicks) return;
    const nowMs = typeof performance !== "undefined" ? performance.now() : 0;
    const isLargeJump = Math.abs(clampedAria - this.lastAriaFlicks) >= FLICKS_PER_SECOND / 4;
    if (this.lastAriaFlicks < 0 || isLargeJump || nowMs - this.lastAriaSyncMs >= 250) {
      this.canvas.setAttribute("aria-valuenow", String(clampedAria));
      this.canvas.setAttribute("aria-valuetext", text);
      this.lastAriaFlicks = clampedAria;
      this.lastAriaSyncMs = nowMs;
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => {
      this.renderTick();
      this.scheduleNextFrame();
    });
  }
}
