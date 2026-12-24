import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import type { ZoomPresetPxPerSec } from "../timeline/types";
import type { IStudioPlaybackBridge, StudioTimelineSize } from "../viewport/types";
import type { StudioEditorStore } from "./editor-store";
import type { EditorSnapshot } from "./editor-store-types";
import type { TimelineToolbarActions } from "./studio-timeline-toolbar";
import type { TimelineController } from "./timeline-controller";

export interface SiteStudioTimelinePanelProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly bridge: IStudioPlaybackBridge;
  readonly clockReader: IAudioClockReader;
  readonly controller: TimelineController;
  readonly actions: TimelineToolbarActions;
  readonly snapEnabled: boolean;
  readonly selectedClipId: string | null;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly timelineSize: StudioTimelineSize;
  readonly onTimelineSizeChange: (size: StudioTimelineSize) => void;
  readonly theme: "dark" | "light";
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onDropMedia: (itemId: string, startFlicks: number, targetTrackId?: string) => void;
  readonly onAnnounce: (message: string) => void;
}
