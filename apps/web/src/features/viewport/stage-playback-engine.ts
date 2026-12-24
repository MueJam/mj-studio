import {
  FLICKS_PER_MS,
  type ICompositorPort,
  type IVideoFrameProvider,
  PlaybackCoordinator,
  type PlaybackMetrics,
} from "@muejam/media-engine/playback";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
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
 * Main-thread stage playback engine (`T-039`, Guard #1).
 * Never calls `transferControlToOffscreen()` — acquires 2D fallback directly when no
 * WebGPU compositor/frame provider is injected, and drives `T-017` `PlaybackCoordinator`
 * with zero React re-renders/s.
 */
export class StagePlaybackEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx2d: CanvasRenderingContext2D | null;
  private readonly bridge: IStudioPlaybackBridge;
  private readonly driftEl: HTMLElement | null;
  private readonly coordinator: PlaybackCoordinator;
  private readonly useFallback2d: boolean;
  private model: TimelineViewModel;
  private binItems: readonly StudioMediaBinItem[];
  private rafId: number | null = null;
  private lastDrawnKey = "";
  private disposed = false;

  public constructor(options: StagePlaybackEngineOptions) {
    this.canvas = options.canvas;
    this.bridge = options.bridge;
    this.model = options.model;
    this.binItems = options.binItems;
    this.driftEl = options.driftEl ?? null;
    this.useFallback2d = options.compositor === undefined || options.frameProvider === undefined;
    this.ctx2d = this.useFallback2d ? options.canvas.getContext("2d") : null;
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
    this.renderOnce(performance.now());
  }

  public getMetrics(): PlaybackMetrics {
    return this.coordinator.getMetrics();
  }

  public renderOnce(nowMs: number): void {
    if (this.disposed) return;
    const flicks = this.bridge.clockReader.getPlayheadFlicks();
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
    const active = selectActiveVisualClips(this.model, flicks);
    const key = `${Math.floor(flicks / (FLICKS_PER_MS * 16))}:${active.map((a) => `${a.item.id}:${a.item.transform?.positionNorm.xNorm.toFixed(3)}:${a.item.transform?.opacityNorm.toFixed(2)}:${a.item.captionText ?? ""}`).join("|")}`;
    if (key === this.lastDrawnKey) return;
    this.lastDrawnKey = key;

    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#111113";
    ctx.fillRect(0, 0, w, h);

    for (const { item } of active) {
      this.drawFallbackLayer(ctx, item, w, h);
    }
  }

  private drawFallbackLayer(
    ctx: CanvasRenderingContext2D,
    item: TimelineItemView,
    w: number,
    h: number,
  ): void {
    const t = item.transform;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, t?.opacityNorm ?? 1));
    ctx.translate((t?.positionNorm.xNorm ?? 0.5) * w, (t?.positionNorm.yNorm ?? 0.5) * h);
    ctx.rotate(t?.rotationRad ?? 0);
    if (item.mediaKind === "caption") {
      this.drawCaptionFallback(ctx, item);
    } else {
      this.drawBoxFallback(
        ctx,
        item,
        w * 0.5 * Math.abs(t?.scale.x ?? 1),
        h * 0.5 * Math.abs(t?.scale.y ?? 1),
      );
    }
    ctx.restore();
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
    item: TimelineItemView,
    rw: number,
    rh: number,
  ): void {
    const bin = this.binItems.find((b) => b.id === item.sourceId || b.assetId === item.assetId);
    ctx.fillStyle = item.mediaKind === "image" ? "#2d1f4e" : "#1f2937";
    ctx.fillRect(-rw * 0.5, -rh * 0.5, rw, rh);
    ctx.strokeStyle = "rgba(246, 240, 230, 0.35)";
    ctx.strokeRect(-rw * 0.5, -rh * 0.5, rw, rh);
    ctx.fillStyle = "#f6f0e6";
    ctx.font = "500 18px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(bin?.title ?? item.label, 0, 0);
  }
}
