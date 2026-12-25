export interface LegacyTextStyle {
  readonly fontSize?: number;
  readonly fontFamily?: string;
  readonly color?: string;
  readonly [key: string]: unknown;
}

export interface LegacyTransform {
  readonly x?: number;
  readonly y?: number;
  readonly scale?: number;
  readonly rotation?: number;
  readonly fit?: "cover" | "contain" | "fill" | "native" | "crop";
  readonly [key: string]: unknown;
}

export interface LegacyTimelineItem {
  readonly id: string;
  readonly name?: string;
  readonly type:
    | "video"
    | "image"
    | "text"
    | "subtitle"
    | "audio"
    | "scene"
    | "voice"
    | "effect"
    | "music"
    | "sfx";
  readonly layerId?: string;
  readonly layerIndex?: number;
  readonly start: number;
  readonly duration: number;
  readonly content?: string;
  readonly url?: string;
  readonly audioUrl?: string;
  readonly transform?: LegacyTransform;
  readonly fit?: "cover" | "contain" | "fill" | "native" | "crop";
  readonly opacity?: number;
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly volume?: number;
  readonly playbackRate?: number;
  readonly mediaStartOffset?: number;
  readonly trimStart?: number;
  readonly trimEnd?: number;
  readonly isMuted?: boolean;
  readonly sourceDuration?: number;
  readonly textStyle?: LegacyTextStyle;
  readonly animation?: unknown;
  readonly transition?: unknown;
  readonly transitionIn?: unknown;
  readonly transitionOut?: unknown;
  readonly adjustments?: unknown;
  readonly crop?: unknown;
  readonly motionGraphics?: unknown;
  readonly remotionScene?: unknown;
  readonly localMediaId?: string;
  readonly storageMode?: "local" | "cloud";
  readonly uploadStatus?: "local" | "uploading" | "done" | "error";
  readonly metadata?: Record<string, unknown>;
  readonly [key: string]: unknown;
}

export interface LegacyTimelineLayer {
  readonly id: string;
  readonly type: "visual" | "audio" | "text";
  readonly order: number;
  readonly name?: string;
  readonly isLocked?: boolean;
  readonly isVisible?: boolean;
  readonly isMuted?: boolean;
  readonly clips: readonly LegacyTimelineItem[];
}

export interface ClipMediaRef {
  readonly clipId: string;
  readonly url?: string;
  readonly audioUrl?: string;
  readonly localMediaId?: string;
  readonly storageMode: "local" | "cloud";
  readonly uploadStatus?: "local" | "uploading" | "done" | "error";
}

export interface DecodedLegacyBlocks {
  readonly revision: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly tracksJson: Record<string, unknown>;
  readonly rawItemsById: Readonly<Record<string, LegacyTimelineItem>>;
  readonly clipMediaRefs: Readonly<Record<string, ClipMediaRef>>;
  readonly layers: readonly LegacyTimelineLayer[];
  readonly isLegacy: boolean;
}
