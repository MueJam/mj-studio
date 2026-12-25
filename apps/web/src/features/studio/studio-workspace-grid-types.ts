import type { AudioDuckingConfig } from "../inspector/ducking-config";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  ZoomPresetPxPerSec,
} from "../timeline/types";
import type {
  IStudioPlaybackBridge,
  StudioAspectId,
  StudioBinTab,
  StudioTimelineSize,
} from "../viewport/types";
import type { StudioDrawer, StudioInspectorTab } from "../viewport/use-studio-shell";
import type { StudioEditorStore } from "./editor-store";
import type { EditorSnapshot } from "./editor-store-types";
import type { StagePixelSize, StudioPreviewQuality } from "./studio-stage-geometry";
import type { TimelineToolbarActions } from "./studio-timeline-toolbar";
import type { TimelineController } from "./timeline-controller";

export interface StudioInspectorCallbacks {
  readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
  readonly onCommitSpeed: (clipId: string, speed: number) => void;
  readonly onCommitGain: (clipId: string, gainLinear: number, audioMuted?: boolean) => void;
  readonly onCommitCaptionText: (clipId: string, text: string) => void;
  readonly onCommitCaptionStyle: (clipId: string, fontFamily: string, fontSizePx: number) => void;
  readonly onExtractAudio: (clipId: string) => void;
  readonly onExportWav?: (clipId: string) => void;
  readonly onUpdateDucking: (patch: Partial<AudioDuckingConfig>) => void;
}

export interface StudioWorkspaceGridProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly bridge: IStudioPlaybackBridge;
  readonly controller: TimelineController;
  readonly actions: TimelineToolbarActions;
  readonly snapEnabled: boolean;
  readonly track: TimelineTrackView | null;
  readonly item: TimelineItemView | null;
  readonly selectedClipId: string | null;
  readonly selectedMediaId: string | null;
  readonly activeBinTab: StudioBinTab;
  readonly aspectId: StudioAspectId;
  readonly previewQuality: StudioPreviewQuality;
  readonly stageSize: StagePixelSize;
  readonly inspectorTab: StudioInspectorTab;
  readonly drawer: StudioDrawer;
  readonly timelineSize: StudioTimelineSize;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly shortcutsOn: boolean;
  readonly theme: "dark" | "light";
  readonly locale?: "en" | "ar";
  readonly onUploadToCloud?: (itemId: string) => void;
  readonly canExtractAudio: boolean;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onSelectMedia: (mediaId: string) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onInspectorTabChange: (tab: StudioInspectorTab) => void;
  readonly onAspectChange: (aspect: StudioAspectId) => void;
  readonly onPreviewQualityChange: (quality: StudioPreviewQuality) => void;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly onTimelineSizeChange: (size: StudioTimelineSize) => void;
  readonly onCloseDrawer: () => void;
  readonly onAnnounce: (msg: string) => void;
  readonly inspector: StudioInspectorCallbacks;
}
