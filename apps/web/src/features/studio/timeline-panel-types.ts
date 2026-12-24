import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import type { ZoomPresetPxPerSec } from "../timeline/types";
import type { StudioEditorStore } from "./editor-store";
import type { EditorSnapshot } from "./editor-store-types";

export interface SiteStudioTimelinePanelProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly clockReader: IAudioClockReader;
  readonly selectedClipId: string | null;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly theme: "dark" | "light";
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onDropMedia: (itemId: string, startFlicks: number, targetTrackId?: string) => void;
  readonly onAnnounce: (message: string) => void;
}
