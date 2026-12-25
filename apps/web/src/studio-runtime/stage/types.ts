import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import type { TimelineViewModel } from "../timeline/types";

export const STUDIO_ASPECT_IDS = ["16:9", "9:16", "1:1", "4:5"] as const;
export type StudioAspectId = (typeof STUDIO_ASPECT_IDS)[number];

export type StudioBinTab = "media" | "transcript" | "recipes" | "code";
export type StudioTheme = "dark" | "light";
export const STUDIO_TIMELINE_SIZES = ["compact", "comfort", "tall"] as const;
export type StudioTimelineSize = (typeof STUDIO_TIMELINE_SIZES)[number];

export interface StudioMediaBinItem {
  readonly id: string;
  readonly title: string;
  readonly kind: "video" | "image" | "audio" | "caption";
  readonly durationFlicks: number;
  readonly fitMode: "contain" | "cover" | "native";
  readonly speedMultiplier: number;
  readonly assetId?: string;
  readonly fileName?: string;
  readonly mimeType?: string;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly hasAudio?: boolean;
  readonly waveform?: readonly number[];
  readonly proxyStatus?: "none" | "written" | "skipped";
  /** Local-first storage state (`local` stays in OPFS until user clicks "Upload to Cloud"). */
  readonly storageMode?: "local" | "cloud";
  readonly uploadStatus?: "local" | "uploading" | "done" | "error";
  readonly uploadProgressPct?: number;
  readonly localMediaId?: string;
  /** Runtime-only preview URL (never persisted). */
  readonly thumbnailUrl?: string;
  /** Runtime-only media URL (never persisted). */
  readonly sourceUrl?: string;
  /** Runtime-only original file/Blob for on-demand WebCodecs scrub frames (never persisted). */
  readonly sourceBlob?: Blob;
}

export interface IStudioPlaybackBridge {
  readonly clockReader: IAudioClockReader;
  readonly sab?: SharedArrayBuffer;
  play(): void;
  pause(): void;
  togglePlay(): void;
  isPlaying(): boolean;
  seekToFlicks(flicks: number): void;
  /** Update the playable timeline bound without resetting the SAB clock or playhead. */
  setDuration?(durationFlicks: number): void;
  subscribePlaying?(listener: (playing: boolean) => void): () => void;
  attachViewportOffscreen?(offscreen: OffscreenCanvas): void;
  dispose(): void;
}

export interface StudioWorkspaceProps {
  readonly projectTitle?: string;
  readonly model?: TimelineViewModel;
  readonly binItems?: readonly StudioMediaBinItem[];
  readonly bridge?: IStudioPlaybackBridge;
  readonly onNavigateBilling?: () => void;
}
