import {
  FLICKS_PER_MS,
  type ICompositorPort,
  type IVideoFrameProvider,
  PlaybackCoordinator,
  type PlaybackMetrics,
} from "@muejam/media-engine/playback";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { TimelineViewModel } from "../timeline/types";
import { renderStage2dFallback } from "./stage-2d-fallback";
import { StageHandleAuditor, type StageHandleSnapshot } from "./stage-handle-auditor";
import { StageMediaCache } from "./stage-media-cache";
import { selectActiveAudioClips, toPlaybackDescriptors } from "./stage-playback-helpers";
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
    this.lastDrawnKey = renderStage2dFallback({
      ctx,
      canvas: this.canvas,
      model: this.model,
      binItems: this.binItems,
      mediaCache: this.mediaCache,
      flicks,
      isPlaying: this.bridge.isPlaying(),
      lastDrawnKey: this.lastDrawnKey,
    });
  }
}
