import {
  FLICKS_PER_MS,
  type ICompositorPort,
  type IVideoFrameProvider,
  PlaybackCoordinator,
  type PlaybackMetrics,
} from "@muejam/media-engine/playback";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import { StageHandleAuditor, type StageHandleSnapshot } from "./stage-handle-auditor";
import { computeFitBox, StageMediaCache } from "./stage-media-cache";
import {
  selectActiveAudioClips,
  selectActiveVisualClips,
  toPlaybackDescriptors,
} from "./stage-playback-helpers";
import type { IStudioPlaybackBridge, StudioMediaBinItem } from "./types";
import type { WebGpuStageRuntime } from "./webgpu-stage-runtime";

export type StageRendererMode = "initializing" | "webgpu" | "fallback-2d";

export interface StageHandleTelemetry extends StageHandleSnapshot {
  readonly rendererMode: StageRendererMode;
  readonly lastDriftMs: number;
}

export interface StagePlaybackEngineOptions {
  readonly canvas: HTMLCanvasElement;
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly driftEl?: HTMLElement | null;
  readonly audioUnavailable?: boolean;
  readonly frameProvider?: IVideoFrameProvider;
  readonly compositor?: ICompositorPort;
  readonly handleAuditor?: StageHandleAuditor;
  readonly disableWebGpu?: boolean;
  readonly onDeviceLost?: (message: string) => void;
}

const NOOP_FRAME_PROVIDER: IVideoFrameProvider = {
  acquireFrameAtSourcePts: () => null,
};

const NOOP_COMPOSITOR: ICompositorPort = {
  renderFrame: () => undefined,
};

function hasNavigatorGpu(): boolean {
  if (typeof navigator === "undefined") return false;
  return (navigator as unknown as { readonly gpu?: unknown }).gpu !== undefined;
}

function defaultTargetTexture(canvas: HTMLCanvasElement) {
  return {
    width: canvas.width,
    height: canvas.height,
    format: "rgba8unorm" as const,
    createView: () => null,
    destroy: () => undefined,
  };
}

function resolveInitialRendererMode(options: StagePlaybackEngineOptions): {
  readonly mode: StageRendererMode;
  readonly shouldTryWebGpu: boolean;
} {
  const hasInjectedGpu = options.compositor !== undefined && options.frameProvider !== undefined;
  if (hasInjectedGpu) return { mode: "webgpu", shouldTryWebGpu: false };
  const shouldTryWebGpu = options.disableWebGpu !== true && hasNavigatorGpu();
  return { mode: shouldTryWebGpu ? "initializing" : "fallback-2d", shouldTryWebGpu };
}

/**
 * Main-thread stage playback engine (`T-039`).
 * Lazily boots `T-014` `WebGpuCompositor` driven by `T-016`/`T-017` audio master clock,
 * gracefully falling back to 2D `<canvas>` when WebGPU is unavailable, with zero React
 * re-renders/s and deterministic `VideoFrame`/`AudioData` handle closing.
 */
export class StagePlaybackEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly bridge: IStudioPlaybackBridge;
  private readonly driftEl: HTMLElement | null;
  private readonly audioUnavailable: boolean;
  private readonly auditor: StageHandleAuditor;
  private readonly mediaCache: StageMediaCache;
  private readonly onDeviceLost: ((message: string) => void) | undefined;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private coordinator: PlaybackCoordinator;
  private gpuRuntime: WebGpuStageRuntime | null = null;
  private rendererMode: StageRendererMode;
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
    this.audioUnavailable = options.audioUnavailable ?? false;
    this.auditor = options.handleAuditor ?? new StageHandleAuditor();
    this.onDeviceLost = options.onDeviceLost;
    this.mediaCache = new StageMediaCache(() => {
      this.lastDrawnKey = "";
    });

    const initial = resolveInitialRendererMode(options);
    this.rendererMode = initial.mode;
    if (this.rendererMode === "fallback-2d") {
      this.ctx2d = options.canvas.getContext("2d");
    }

    this.coordinator = new PlaybackCoordinator({
      clockReader: options.bridge.clockReader,
      frameProvider: options.frameProvider ?? NOOP_FRAME_PROVIDER,
      compositor: options.compositor ?? NOOP_COMPOSITOR,
      targetTexture: defaultTargetTexture(options.canvas),
      canvasWidthPx: options.canvas.width,
      canvasHeightPx: options.canvas.height,
      audioUnavailable: this.audioUnavailable,
    });
    this.syncDatasetTelemetry(0);
    if (initial.shouldTryWebGpu) void this.initWebGpuRuntime();
    this.startLoop();
  }

  public updateScene(model: TimelineViewModel, binItems: readonly StudioMediaBinItem[]): void {
    this.model = model;
    this.binItems = binItems;
    this.lastDrawnKey = "";
    this.lastRenderedFlicks = -1;
    this.renderOnce(typeof performance !== "undefined" ? performance.now() : 0);
  }

  public getMetrics(): PlaybackMetrics {
    return this.coordinator.getMetrics();
  }

  public getHandleTelemetry(): StageHandleTelemetry {
    const snap = this.auditor.snapshot();
    const driftMs = this.coordinator.getMetrics().lastDriftFlicks / FLICKS_PER_MS;
    return {
      ...snap,
      rendererMode: this.rendererMode,
      lastDriftMs: Number.isFinite(driftMs) ? driftMs : 0,
    };
  }

  public renderOnce(nowMs: number): void {
    if (this.disposed) return;
    const flicks = this.bridge.clockReader.getPlayheadFlicks();
    const playing = this.bridge.isPlaying();
    if (
      this.rendererMode === "fallback-2d" &&
      !playing &&
      flicks === this.lastRenderedFlicks &&
      this.lastDrawnKey !== ""
    ) {
      return;
    }
    this.lastRenderedFlicks = flicks;
    const includeCaptions = this.rendererMode === "webgpu" && this.gpuRuntime !== null;
    const descriptors = toPlaybackDescriptors(
      this.model,
      flicks,
      this.canvas.width,
      this.canvas.height,
      { includeCaptions },
    );
    if (this.canvas.width > 0 && this.canvas.height > 0) {
      this.coordinator.tick(nowMs, descriptors);
    }
    if (this.rendererMode === "fallback-2d") this.draw2dFallback(flicks);
    const driftMs = this.coordinator.getMetrics().lastDriftFlicks / FLICKS_PER_MS;
    this.syncDatasetTelemetry(driftMs);
    if (this.driftEl !== null) {
      const tc = formatSmpteTimecode(flicks, this.model.fpsNum, this.model.fpsDen);
      const audible = selectActiveAudioClips(this.model, flicks).filter((c) => c.audible).length;
      this.driftEl.textContent = `${tc} · Δ${driftMs.toFixed(1)}ms · ${audible} ch`;
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.gpuRuntime?.dispose();
    this.gpuRuntime = null;
    this.mediaCache.dispose();
    this.coordinator.dispose();
    this.syncDatasetTelemetry(0);
  }

  private async initWebGpuRuntime(): Promise<void> {
    try {
      const { createWebGpuStageRuntime } = await import("./webgpu-stage-runtime");
      if (this.disposed) return;
      const runtime = await createWebGpuStageRuntime({
        canvas: this.canvas,
        mediaCache: this.mediaCache,
        auditor: this.auditor,
        getScene: () => ({
          model: this.model,
          binItems: this.binItems,
          playheadFlicks: this.bridge.clockReader.getPlayheadFlicks(),
          isPlaying: this.bridge.isPlaying(),
        }),
        onDeviceLost: (message) => {
          this.onDeviceLost?.(message);
        },
      });
      if (this.disposed) {
        runtime?.dispose();
        return;
      }
      if (runtime === null) {
        this.activateFallback2d();
        return;
      }
      this.gpuRuntime = runtime;
      this.coordinator.dispose();
      this.coordinator = new PlaybackCoordinator({
        clockReader: this.bridge.clockReader,
        frameProvider: runtime.frameProvider,
        compositor: runtime.compositor,
        targetTexture: runtime.targetTexture,
        canvasWidthPx: this.canvas.width,
        canvasHeightPx: this.canvas.height,
        audioUnavailable: this.audioUnavailable,
      });
      this.rendererMode = "webgpu";
      this.lastDrawnKey = "";
      this.lastRenderedFlicks = -1;
      this.renderOnce(typeof performance !== "undefined" ? performance.now() : 0);
    } catch {
      if (!this.disposed) this.activateFallback2d();
    }
  }

  private activateFallback2d(): void {
    this.rendererMode = "fallback-2d";
    this.ctx2d = this.canvas.getContext("2d");
    this.lastDrawnKey = "";
    this.lastRenderedFlicks = -1;
    this.renderOnce(typeof performance !== "undefined" ? performance.now() : 0);
  }

  private syncDatasetTelemetry(driftMs: number): void {
    const ds = this.canvas.dataset;
    if (ds === undefined) return;
    const snap = this.auditor.snapshot();
    ds.renderer = this.rendererMode;
    ds.openVideoFrames = String(snap.openVideoFrames);
    ds.openAudioData = String(snap.openAudioData);
    ds.driftMs = driftMs.toFixed(2);
  }

  private startLoop(): void {
    if (typeof requestAnimationFrame !== "function") return;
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
    for (const { item } of ordered) this.drawFallbackLayer(ctx, item, flicks, isPlaying, w, h);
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

  private drawCaptionFallback(ctx: CanvasRenderingContext2D, item: TimelineItemView): void {
    const sizePx = Math.round(item.captionFontSizePx ?? 36);
    ctx.font = `600 ${sizePx}px ${item.captionFontFamily ?? "system-ui"}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f6f0e6";
    ctx.fillText(item.captionText ?? item.label, 0, 0);
  }

  private drawVisualFallback(
    ctx: CanvasRenderingContext2D,
    item: TimelineItemView,
    flicks: number,
    isPlaying: boolean,
    w: number,
    h: number,
  ): void {
    const t = item.transform;
    const bin = this.findBinForItem(item);
    const drawable = this.mediaCache.getDrawable(item, bin, flicks, isPlaying);
    if (drawable !== null) {
      const fit = computeFitBox(drawable.width, drawable.height, w, h, t?.fitMode ?? "contain");
      const dw = fit.w * (t?.scale.x ?? 1);
      const dh = fit.h * (t?.scale.y ?? 1);
      ctx.drawImage(drawable.source, -dw * 0.5, -dh * 0.5, dw, dh);
      return;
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
  }

  private drawFallbackLayer(
    ctx: CanvasRenderingContext2D,
    item: TimelineItemView,
    flicks: number,
    isPlaying: boolean,
    w: number,
    h: number,
  ): void {
    const t = item.transform;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, t?.opacityNorm ?? 1));
    ctx.translate((t?.positionNorm.xNorm ?? 0.5) * w, (t?.positionNorm.yNorm ?? 0.5) * h);
    ctx.rotate(t?.rotationRad ?? 0);
    if (item.mediaKind === "caption") this.drawCaptionFallback(ctx, item);
    else this.drawVisualFallback(ctx, item, flicks, isPlaying, w, h);
    ctx.restore();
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
    const shortSidePx = Math.min(canvasWidthPx, canvasHeightPx);
    const titlePx = Math.max(20, Math.round(shortSidePx * 0.046));
    const subPx = Math.max(11, Math.round(shortSidePx * 0.0165));
    const padPx = Math.max(16, Math.round(shortSidePx * 0.032));
    const maxTextW = Math.max(80, rw - padPx * 2);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f5f8fb";
    ctx.font = `650 ${titlePx}px "Instrument Sans Variable", system-ui, sans-serif`;
    ctx.fillText(label, left + padPx, top + rh - padPx - subPx * 1.75, maxTextW);
    ctx.fillStyle = "rgba(214, 228, 240, 0.72)";
    ctx.font = `500 ${subPx}px "Instrument Sans Variable", system-ui, sans-serif`;
    ctx.fillText(
      "Import media and drag it here to preview frames",
      left + padPx,
      top + rh - padPx,
      maxTextW,
    );
  }
}
