import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import type { TrackKind } from "@muejam/sdk";
import type { RefObject } from "react";

export type TimelineFitMode = "contain" | "cover" | "native";
export type TimelineColorSpace = "rec709" | "bt2020_pq" | "bt2020_hlg";
export type TimelineAudioRole = "voice" | "music" | "other";
export type TimelineMediaKind = "video" | "image" | "audio" | "vector" | "caption" | "generator";

export interface TimelineTransformView {
  readonly positionNorm: { readonly xNorm: number; readonly yNorm: number };
  readonly anchorNorm: { readonly xNorm: number; readonly yNorm: number };
  readonly scale: { readonly x: number; readonly y: number };
  readonly rotationRad: number;
  readonly fitMode: TimelineFitMode;
  readonly opacityNorm: number;
}

export interface TimelineAnchorView {
  readonly clipId: string;
  readonly sourcePtsFlicks: number;
}

export interface TimelineBookmark {
  readonly id: string;
  readonly flicks: number;
  readonly label?: string;
  readonly colorIndex?: number;
}

export function createIdentityTransform(
  fitMode: TimelineFitMode = "contain",
): TimelineTransformView {
  return {
    positionNorm: { xNorm: 0.5, yNorm: 0.5 },
    anchorNorm: { xNorm: 0.5, yNorm: 0.5 },
    scale: { x: 1, y: 1 },
    rotationRad: 0,
    fitMode,
    opacityNorm: 1,
  };
}

export interface TimelineInteractionCallbacks {
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onMoveClip: (clipId: string, targetTrackId: string, startFlicks: number) => void;
  readonly onTrimClip: (
    clipId: string,
    edge: "left" | "right",
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
  ) => void;
  /** Pointer-anchored zoom request (wheel/trackpad pinch): new zoom plus compensated scroll. */
  readonly onZoomAtPointer?: (zoomPxPerSec: number, scrollLeftPx: number) => void;
  /** Horizontal scroll change from wheel/trackpad so controlled scroll state stays in sync. */
  readonly onScrollChange?: (scrollLeftPx: number) => void;
}

export interface UseCanvasTimelineParams {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly timecodeRef: RefObject<HTMLElement | null>;
  readonly clockReader: IAudioClockReader;
  readonly model: TimelineViewModel;
  readonly options: TimelineRenderOptions;
  readonly theme: "dark" | "light";
  readonly callbacks: TimelineInteractionCallbacks;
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
  readonly mediaKind?: TimelineMediaKind;
  readonly assetId?: string;
  readonly masterWidthPx?: number;
  readonly masterHeightPx?: number;
  readonly sourceInFlicks?: number;
  readonly speedMultiplier?: number;
  readonly gainLinear?: number;
  readonly audioMuted?: boolean;
  readonly hasEmbeddedAudio?: boolean;
  readonly sampleRateHz?: number;
  readonly audioRole?: TimelineAudioRole;
  readonly colorSpace?: TimelineColorSpace;
  readonly transform?: TimelineTransformView;
  readonly anchor?: TimelineAnchorView;
  readonly captionText?: string;
  readonly captionFontFamily?: string;
  readonly captionFontSizePx?: number;
}

export interface TimelineTrackView {
  readonly trackId: string;
  readonly kind: TrackKind;
  readonly label: string;
  readonly items: readonly TimelineItemView[];
  readonly muted?: boolean;
  readonly locked?: boolean;
  readonly hidden?: boolean;
}

export interface TimelineViewModel {
  readonly durationFlicks: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly tracks: readonly TimelineTrackView[];
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly colorSpace?: TimelineColorSpace;
  readonly audioSampleRateHz?: number;
}

export interface TimelineArtwork {
  readonly kind: TimelineTrackView["kind"] | "video" | "image" | "audio" | "caption";
  readonly title: string;
  readonly thumbnailUrl?: string;
  readonly sourceUrl?: string;
  readonly sourceBlob?: Blob;
  readonly sourceDurationFlicks?: number;
}

export interface TimelineRenderOptions {
  readonly zoomPxPerSec: number;
  readonly scrollLeftPx: number;
  readonly selectedClipId: string | null;
  readonly selectedClipIds?: readonly string[];
  readonly snapEnabled?: boolean;
  readonly playheadFlicks?: number;
  readonly bookmarks?: readonly TimelineBookmark[];
  readonly dragPreview?: TimelineDragPreview | null;
  readonly snapGuideFlicks?: number | null;
  /** Optional media artwork keyed by bin item id (clip.sourceId ?? clip.id). */
  readonly artwork?: Readonly<Record<string, TimelineArtwork>>;
}

export interface TimelineDragPreview {
  readonly kind: "move" | "trim-left" | "trim-right";
  readonly clipId: string;
  readonly trackId?: string;
  readonly startFlicks?: number;
  readonly durationFlicks?: number;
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
export const TIMELINE_LABEL_COL_WIDTH_PX = 0;
export const ZOOM_PRESETS_PX_PER_SEC = [24, 48, 96, 192] as const;
export const MIN_TIMELINE_ZOOM_PX_PER_SEC = 12;
export const MAX_TIMELINE_ZOOM_PX_PER_SEC = 480;
/** Continuous timeline zoom in pixels/second (presets are shortcuts into the same range). */
export type ZoomPresetPxPerSec = number;

export function clampTimelineZoomPxPerSec(value: number): number {
  if (!Number.isFinite(value)) return 96;
  return Math.min(
    MAX_TIMELINE_ZOOM_PX_PER_SEC,
    Math.max(MIN_TIMELINE_ZOOM_PX_PER_SEC, Math.round(value)),
  );
}
