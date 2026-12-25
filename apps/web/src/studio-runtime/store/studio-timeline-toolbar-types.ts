import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { RefObject } from "react";
import type { TimelineViewModel, ZoomPresetPxPerSec } from "../timeline/types";

export interface TimelineToolbarActions {
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onSplit: () => void;
  readonly onDelete: () => void;
  readonly onLift: () => void;
  readonly onMergeNext?: () => void;
  readonly onDuplicate: () => void;
  readonly onCopy: () => void;
  readonly onCut: () => void;
  readonly onPaste: () => void;
  readonly onExtractAudio?: () => void;
  readonly onAddBookmark: () => void;
  readonly onToggleSnap: () => void;
  readonly onAddTrack: (kind: "overlay" | "audio" | "caption") => void;
}

export interface SiteStudioTimelineToolbarProps {
  readonly model: TimelineViewModel;
  readonly selectedClipId: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly snapEnabled: boolean;
  readonly canExtractAudio?: boolean;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly timecodeRef: RefObject<HTMLElement | null>;
  readonly playing: boolean;
  readonly onTogglePlay: () => void;
  readonly onStep: (deltaSec: number) => void;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly actions: TimelineToolbarActions;
}

export function metaText(model: TimelineViewModel): string {
  const clipCount = model.tracks.reduce((count, track) => count + track.items.length, 0);
  const seconds = (model.durationFlicks / FLICKS_PER_SECOND).toFixed(1);
  return `${model.tracks.length} tracks · ${clipCount} clips · ${seconds}s`;
}
