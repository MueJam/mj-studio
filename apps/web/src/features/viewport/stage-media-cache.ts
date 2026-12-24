import { requestScrubFrame } from "@muejam/media-engine/preview";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { TimelineItemView } from "../timeline/types";
import type { StudioMediaBinItem } from "./types";

interface CachedVideo {
  readonly kind: "video";
  readonly el: HTMLVideoElement;
  readonly url: string;
  failed: boolean;
}

interface CachedImage {
  readonly kind: "image";
  readonly el: HTMLImageElement;
  readonly url: string;
}

type CachedEntry = CachedVideo | CachedImage;

export interface DrawableFrame {
  readonly source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  readonly isPoster: boolean;
}

/**
 * Caches muted HTMLVideoElement / HTMLImageElement preview elements keyed by URL.
 * Drives smooth native `.play()` during playback (avoiding seek-starvation black frames),
 * precise seeking when paused/scrubbing, and falls back to `thumbnailUrl` poster frames
 * while decoding or if a container codec fails in Chromium.
 */
export class StageMediaCache {
  private readonly entries = new Map<string, CachedEntry>();
  private readonly onReady: () => void;

  public constructor(onReady: () => void) {
    this.onReady = onReady;
  }

  private resolveSourceFrame(
    item: TimelineItemView,
    sourceUrl: string,
    sourceBlob: Blob | undefined,
    timelineFlicks: number,
    isPlaying: boolean,
  ): DrawableFrame | null {
    return item.mediaKind === "image"
      ? this.getImage(sourceUrl, false)
      : this.getVideoFrame(item, sourceUrl, sourceBlob, timelineFlicks, isPlaying);
  }

  public getDrawable(
    item: TimelineItemView,
    bin: StudioMediaBinItem | undefined,
    timelineFlicks: number,
    isPlaying: boolean,
  ): DrawableFrame | null {
    if (typeof document === "undefined") return null;
    if (bin?.sourceUrl) {
      const frame = this.resolveSourceFrame(
        item,
        bin.sourceUrl,
        bin.sourceBlob,
        timelineFlicks,
        isPlaying,
      );
      if (frame !== null) return frame;
    }
    return bin?.thumbnailUrl ? this.getImage(bin.thumbnailUrl, true) : null;
  }

  public pauseAll(): void {
    for (const entry of this.entries.values()) {
      if (entry.kind === "video" && !entry.el.paused) entry.el.pause();
    }
  }

  public dispose(): void {
    for (const entry of this.entries.values()) {
      if (entry.kind === "video") {
        entry.el.pause();
        entry.el.removeAttribute("src");
        entry.el.load();
      }
    }
    this.entries.clear();
  }

  private getImage(url: string, isPoster: boolean): DrawableFrame | null {
    let entry = this.entries.get(url);
    if (entry === undefined) {
      const el = new Image();
      el.onload = () => this.onReady();
      el.src = url;
      entry = { kind: "image", el, url };
      this.entries.set(url, entry);
    }
    if (entry.kind !== "image" || !entry.el.complete || entry.el.naturalWidth === 0) return null;
    return {
      source: entry.el,
      width: entry.el.naturalWidth,
      height: entry.el.naturalHeight,
      isPoster,
    };
  }

  private ensureVideoEntry(url: string): CachedVideo {
    const existing = this.entries.get(url);
    if (existing !== undefined && existing.kind === "video") return existing;
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    if (!url.startsWith("blob:") && !url.startsWith("data:")) el.crossOrigin = "anonymous";
    const entry: CachedVideo = { kind: "video", el, url, failed: false };
    el.onloadeddata = () => this.onReady();
    el.oncanplay = () => this.onReady();
    el.onseeked = () => this.onReady();
    el.onerror = () => {
      entry.failed = true;
      this.onReady();
    };
    el.src = url;
    el.load();
    this.entries.set(url, entry);
    return entry;
  }

  private computeTargetSec(el: HTMLVideoElement, item: TimelineItemView, flicks: number): number {
    const offsetSec = Math.max(0, (flicks - item.startFlicks) / FLICKS_PER_SECOND);
    const sourceInSec = (item.sourceInFlicks ?? 0) / FLICKS_PER_SECOND;
    const targetSec = sourceInSec + offsetSec * (item.speedMultiplier ?? 1);
    const maxSec = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : targetSec;
    return Math.min(maxSec, Math.max(0, targetSec));
  }

  private syncVideoElement(
    entry: CachedVideo,
    item: TimelineItemView,
    timelineFlicks: number,
    isPlaying: boolean,
  ): void {
    const el = entry.el;
    const speed = item.speedMultiplier ?? 1;
    const clampedSec = this.computeTargetSec(el, item, timelineFlicks);
    if (
      Number.isFinite(speed) &&
      speed >= 0.125 &&
      speed <= 16 &&
      Math.abs(el.playbackRate - speed) > 0.01
    ) {
      el.playbackRate = speed;
    }
    const tolerance = isPlaying ? 0.25 : 0.04;
    if (Math.abs(el.currentTime - clampedSec) > tolerance && !el.seeking) {
      this.safeSeek(el, clampedSec);
    }
    if (isPlaying && el.paused) void el.play().catch(() => {});
    if (!isPlaying && !el.paused) el.pause();
  }

  private safeSeek(el: HTMLVideoElement, sec: number): void {
    try {
      el.currentTime = sec;
    } catch {
      // Ignore seeks before metadata finishes loading.
    }
  }

  private getVideoFrame(
    item: TimelineItemView,
    url: string,
    sourceBlob: Blob | undefined,
    timelineFlicks: number,
    isPlaying: boolean,
  ): DrawableFrame | null {
    const entry = this.ensureVideoEntry(url);
    if (!isPlaying || entry.failed) {
      // Paused/scrubbing (and unsupported native codecs like OBS .mkv/HEVC): decode exact frames
      // via WebCodecs/Mediabunny so previews render even when `<video>` fails to load.
      const targetSec = this.computeTargetSec(entry.el, item, timelineFlicks);
      const scrubCanvas = requestScrubFrame(url, sourceBlob, targetSec, this.onReady);
      if (scrubCanvas !== null) {
        return {
          source: scrubCanvas,
          width: scrubCanvas.width,
          height: scrubCanvas.height,
          isPoster: false,
        };
      }
      if (entry.failed) return null;
    }
    this.syncVideoElement(entry, item, timelineFlicks, isPlaying);
    if (entry.el.readyState < 2 || entry.el.videoWidth === 0) return null;
    return {
      source: entry.el,
      width: entry.el.videoWidth,
      height: entry.el.videoHeight,
      isPoster: false,
    };
  }
}

export function computeFitBox(
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  fitMode: "contain" | "cover" | "native",
): { readonly w: number; readonly h: number } {
  if (fitMode === "native") return { w: srcW, h: srcH };
  const scale =
    fitMode === "cover"
      ? Math.max(canvasW / srcW, canvasH / srcH)
      : Math.min(canvasW / srcW, canvasH / srcH);
  return { w: srcW * scale, h: srcH * scale };
}
