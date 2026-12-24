import {
  FLICKS_PER_MS,
  type ICompositorPort,
  type IVideoFrameProvider,
  PlaybackCoordinator,
  type PlaybackMetrics,
} from "@muejam/media-engine/playback";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import { computeFitBox, StageMediaCache } from "./stage-media-cache";
import {
  selectActiveAudioClips,
  selectActiveVisualClips,
  toPlaybackDescriptors,
} from "./stage-playback-helpers";
import type { IStudioPlaybackBridge, StudioMediaBinItem } from "./types";

export interface StagePlaybackEngineOptions {
  readonly canvas: HTMLCanvasElement;
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly driftEl?: HTMLElement | null;
  readonly audioUnavailable?: boolean;
  readonly frameProvider?: IVideoFrameProvider;
  readonly compositor?: ICompositorPort;
  readonly onDeviceLost?: (message: string) => void;
}

const NOOP_FRAME_PROVIDER: IVideoFrameProvider = {
  acquireFrameAtSourcePts: () => null,
};

const NOOP_COMPOSITOR: ICompositorPort = {
  renderFrame: () => undefined,
};

/**
 * Main-thread stage playback engine (`T-039`).
 * Renders real decoded `<video>`/`<img>` frames (honoring fitMode, transform, and multi-track
 * stacking order: `main` bottom → `overlay` above → `caption` top), falling back to a slate
 * box only when no media source is loaded yet.
 */
export class StagePlaybackEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx2d: CanvasRenderingContext2D | null;
  private readonly bridge: IStudioPlaybackBridge;
  private readonly driftEl: HTMLElement | null;
  private readonly coordinator: PlaybackCoordinator;
  private readonly useFallback2d: boolean;
  private readonly mediaCache: StageMediaCache;
  private model: TimelineViewModel;
  private binItems: readonly StudioMediaBinItem[];
  private rafId: number | null = null;
  private lastDrawnKey = "";
  private lastRenderedFlicks = -1;
  private disposed = false;

  public constructor(options: StagePlaybackEngineOptions) {
    this.canvas = options.canvas;
    this.bridge = options.bridge;
    this.model = options.model;
    this.binItems = options.binItems;
    this.driftEl = options.driftEl ?? null;
    this.useFallback2d = options.compositor === undefined || options.frameProvider === undefined;
    this.ctx2d = this.useFallback2d ? options.canvas.getContext("2d") : null;
    this.mediaCache = new StageMediaCache(() => {
      this.lastDrawnKey = "";
    });
    this.coordinator = new PlaybackCoordinator({
      clockReader: options.bridge.clockReader,
      frameProvider: options.frameProvider ?? NOOP_FRAME_PROVIDER,
      compositor: options.compositor ?? NOOP_COMPOSITOR,
      targetTexture: {
        width: options.canvas.width,
        height: options.canvas.height,
        format: "rgba8unorm",
        createView: () => null,
        destroy: () => undefined,
      },
      canvasWidthPx: options.canvas.width,
      canvasHeightPx: options.canvas.height,
      audioUnavailable: options.audioUnavailable ?? true,
    });
    this.startLoop();
  }

  public updateScene(model: TimelineViewModel, binItems: readonly StudioMediaBinItem[]): void {
    this.model = model;
    this.binItems = binItems;
    this.lastDrawnKey = "";
    this.lastRenderedFlicks = -1;
    this.renderOnce(performance.now());
  }

  public getMetrics(): PlaybackMetrics {
    return this.coordinator.getMetrics();
  }

  public renderOnce(nowMs: number): void {
    if (this.disposed) return;
    const flicks = this.bridge.clockReader.getPlayheadFlicks();
    const playing = this.bridge.isPlaying();
    // Idle shortcut: paused, unchanged playhead and a clean frame means zero heavy work per rAF.
    if (
      this.useFallback2d &&
      !playing &&
      flicks === this.lastRenderedFlicks &&
      this.lastDrawnKey !== ""
    ) {
      return;
    }
    this.lastRenderedFlicks = flicks;
    const descriptors = toPlaybackDescriptors(
      this.model,
      flicks,
      this.canvas.width,
      this.canvas.height,
    );
    this.coordinator.tick(nowMs, descriptors);
    if (this.useFallback2d) this.draw2dFallback(flicks);
    if (this.driftEl !== null) {
      const driftMs = this.coordinator.getMetrics().lastDriftFlicks / FLICKS_PER_MS;
      const tc = formatSmpteTimecode(flicks, this.model.fpsNum, this.model.fpsDen);
      const audible = selectActiveAudioClips(this.model, flicks).filter((c) => c.audible).length;
      this.driftEl.textContent = `${tc} · Δ${driftMs.toFixed(1)}ms · ${audible} ch`;
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.mediaCache.dispose();
    this.coordinator.dispose();
  }

  private startLoop(): void {
    const step = (nowMs: number): void => {
      if (this.disposed) return;
      this.renderOnce(nowMs);
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private draw2dFallback(flicks: number): void {
    const ctx = this.ctx2d;
    if (ctx === null) return;
    const isPlaying = this.bridge.isPlaying();
    if (!isPlaying) this.mediaCache.pauseAll();
    const active = selectActiveVisualClips(this.model, flicks);
    const ordered = [...active].sort((a, b) => {
      const rank = (k: string) => (k === "main" ? 0 : k === "overlay" ? 1 : 2);
      return rank(a.track.kind) - rank(b.track.kind);
    });
    const key = `${isPlaying ? "P" : "S"}:${Math.floor(flicks / (FLICKS_PER_MS * 16))}:${ordered.map((a) => `${a.item.id}:${a.item.transform?.positionNorm.xNorm.toFixed(3)}:${a.item.transform?.opacityNorm.toFixed(2)}:${a.item.captionText ?? ""}`).join("|")}`;
    if (!isPlaying && key === this.lastDrawnKey) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#111113";
    ctx.fillRect(0, 0, w, h);

    for (const { item } of ordered) {
      this.drawFallbackLayer(ctx, item, flicks, isPlaying, w, h);
    }
    // Media cache readiness callbacks clear lastDrawnKey when a real frame/poster arrives, so the
    // static key lets paused frames settle without re-running descriptor/selection work every rAF.
    this.lastDrawnKey = key;
  }

  private findBinForItem(item: TimelineItemView): StudioMediaBinItem | undefined {
    if (item.sourceId !== undefined) {
      const bySource = this.binItems.find((b) => b.id === item.sourceId);
      if (bySource !== undefined) return bySource;
    }
    if (item.assetId !== undefined && item.assetId.length > 0) {
      const byAsset = this.binItems.find((b) => b.assetId === item.assetId);
      if (byAsset !== undefined) return byAsset;
    }
    return this.binItems.find((b) => b.title === item.label);
  }

  private drawVisualFallback(
    ctx: CanvasRenderingContext2D,
    item: TimelineItemView,
    flicks: number,
    isPlaying: boolean,
    w: number,
    h: number,
  ): boolean {
    const t = item.transform;
    const bin = this.findBinForItem(item);
    const drawable = this.mediaCache.getDrawable(item, bin, flicks, isPlaying);
    if (drawable !== null) {
      const fit = computeFitBox(drawable.width, drawable.height, w, h, t?.fitMode ?? "contain");
      const dw = fit.w * (t?.scale.x ?? 1);
      const dh = fit.h * (t?.scale.y ?? 1);
      ctx.drawImage(drawable.source, -dw * 0.5, -dh * 0.5, dw, dh);
      return !drawable.isPoster;
    }
    this.drawBoxFallback(
      ctx,
      bin?.title ?? item.label,
      item.mediaKind,
      w * Math.abs(t?.scale.x ?? 1),
      h * Math.abs(t?.scale.y ?? 1),
      w,
      h,
    );
    return false;
  }

  private drawFallbackLayer(
    ctx: CanvasRenderingContext2D,
    item: TimelineItemView,
    flicks: number,
    isPlaying: boolean,
    w: number,
    h: number,
  ): boolean {
    const t = item.transform;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, t?.opacityNorm ?? 1));
    ctx.translate((t?.positionNorm.xNorm ?? 0.5) * w, (t?.positionNorm.yNorm ?? 0.5) * h);
    ctx.rotate(t?.rotationRad ?? 0);
    let decoded = true;
    if (item.mediaKind === "caption") {
      this.drawCaptionFallback(ctx, item);
    } else {
      decoded = this.drawVisualFallback(ctx, item, flicks, isPlaying, w, h);
    }
    ctx.restore();
    return decoded;
  }

  private drawCaptionFallback(ctx: CanvasRenderingContext2D, item: TimelineItemView): void {
    const size = Math.round(item.captionFontSizePx ?? 36);
    ctx.font = `600 ${size}px ${item.captionFontFamily ?? "system-ui"}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f6f0e6";
    ctx.fillText(item.captionText ?? item.label, 0, 0);
  }

  private drawBoxFallback(
    ctx: CanvasRenderingContext2D,
    label: string,
    mediaKind: TimelineItemView["mediaKind"],
    rw: number,
    rh: number,
    canvasWidthPx: number,
    canvasHeightPx: number,
  ): void {
    const left = -rw * 0.5;
    const top = -rh * 0.5;
    const palette =
      mediaKind === "image" ? ["#2b2350", "#151428", "#0c0d18"] : ["#1d3348", "#111d2c", "#090e15"];
    const base = ctx.createLinearGradient(left, top, left + rw, top + rh);
    base.addColorStop(0, palette[0] ?? "#1d3348");
    base.addColorStop(0.55, palette[1] ?? "#111d2c");
    base.addColorStop(1, palette[2] ?? "#090e15");
    ctx.fillStyle = base;
    ctx.fillRect(left, top, rw, rh);

    const glow = ctx.createRadialGradient(
      left + rw * 0.22,
      top + rh * 0.18,
      0,
      left + rw * 0.22,
      top + rh * 0.18,
      Math.max(rw, rh) * 0.55,
    );
    glow.addColorStop(0, "rgba(126, 188, 244, 0.26)");
    glow.addColorStop(1, "rgba(126, 188, 244, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(left, top, rw, rh);

    const shortSidePx = Math.min(canvasWidthPx, canvasHeightPx);
    const titlePx = Math.max(20, Math.round(shortSidePx * 0.046));
    const subPx = Math.max(11, Math.round(shortSidePx * 0.0165));
    const pad = Math.max(16, Math.round(shortSidePx * 0.032));
    const maxTextW = Math.max(80, rw - pad * 2);
    // Bottom-left slate copy leaves the frame center clear for captions and overlay layers.
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f5f8fb";
    ctx.font = `650 ${titlePx}px "Instrument Sans Variable", system-ui, sans-serif`;
    ctx.fillText(label, left + pad, top + rh - pad - subPx * 1.75, maxTextW);
    ctx.fillStyle = "rgba(214, 228, 240, 0.72)";
    ctx.font = `500 ${subPx}px "Instrument Sans Variable", system-ui, sans-serif`;
    ctx.fillText(
      "Import media and drag it here to preview frames",
      left + pad,
      top + rh - pad,
      maxTextW,
    );
  }
}
