import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import type { TrackKind } from "@muejam/sdk";
import type { RefObject } from "react";

export interface UseCanvasTimelineParams {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly timecodeRef: RefObject<HTMLElement | null>;
  readonly clockReader: IAudioClockReader;
  readonly model: TimelineViewModel;
  readonly options: TimelineRenderOptions;
  readonly theme: "dark" | "light";
  readonly onDiscreteSeek: (flicks: number) => void;
}

export interface TimelineItemView {
  readonly id: string;
  readonly kind: "clip" | "gap";
  readonly label: string;
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly peaks?: readonly number[];
  readonly sourceId?: string;
}

export interface TimelineTrackView {
  readonly trackId: string;
  readonly kind: TrackKind;
  readonly label: string;
  readonly items: readonly TimelineItemView[];
}

export interface TimelineViewModel {
  readonly durationFlicks: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly tracks: readonly TimelineTrackView[];
}

export interface TimelineRenderOptions {
  readonly zoomPxPerSec: number;
  readonly scrollLeftPx: number;
  readonly selectedClipId: string | null;
}

export interface TimelinePalette {
  readonly canvasBg: string;
  readonly laneBg: string;
  readonly border: string;
  readonly textPrimary: string;
  readonly textMuted: string;
  readonly playhead: string;
  readonly selection: string;
  readonly trackMain: string;
  readonly trackOverlay: string;
  readonly trackAudio: string;
  readonly trackCaption: string;
  readonly gapFill: string;
}

export const TIMELINE_RULER_HEIGHT_PX = 24;
export const TIMELINE_LABEL_COL_WIDTH_PX = 88;
export const ZOOM_PRESETS_PX_PER_SEC = [24, 48, 96, 192] as const;
export type ZoomPresetPxPerSec = (typeof ZOOM_PRESETS_PX_PER_SEC)[number];
