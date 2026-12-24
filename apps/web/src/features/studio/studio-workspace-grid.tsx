import { DEFAULT_AUDIO_DUCKING } from "../inspector/ducking-config";
import ProjectsToolbar from "../projects/projects-toolbar";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  ZoomPresetPxPerSec,
} from "../timeline/types";
import type { IStudioPlaybackBridge, StudioAspectId, StudioBinTab } from "../viewport/types";
import type { StudioEditorStore } from "./editor-store";
import type { EditorSnapshot } from "./editor-store-types";
import StudioMediaColumn from "./studio-media-column";
import { SiteStudioStagePanel } from "./studio-stage-panel";
import { SiteStudioTimelinePanel } from "./studio-timeline-panel";
import { SiteStudioToolsPanel } from "./studio-tools-panel";

export interface StudioWorkspaceGridProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly bridge: IStudioPlaybackBridge;
  readonly track: TimelineTrackView | null;
  readonly item: TimelineItemView | null;
  readonly selectedClipId: string | null;
  readonly activeBinTab: StudioBinTab;
  readonly aspectId: StudioAspectId;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly durationFlicks: number;
  readonly shortcutsOn: boolean;
  readonly theme: "dark" | "light";
  readonly canExtractAudio: boolean;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onAspectChange: (aspect: StudioAspectId) => void;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly onAnnounce: (msg: string) => void;
  readonly inspector: {
    readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
    readonly onCommitSpeed: (clipId: string, speed: number) => void;
    readonly onCommitGain: (clipId: string, gainLinear: number, audioMuted?: boolean) => void;
    readonly onCommitCaptionText: (clipId: string, text: string) => void;
    readonly onCommitCaptionStyle: (clipId: string, fontFamily: string, fontSizePx: number) => void;
    readonly onExtractAudio: (clipId: string) => void;
    readonly onExportWav?: (clipId: string) => void;
    readonly onUpdateDucking: (
      patch: Partial<import("../inspector/ducking-config").AudioDuckingConfig>,
    ) => void;
  };
}

export function StudioWorkspaceGrid(p: StudioWorkspaceGridProps) {
  const timeline = p.editor.project.timeline;
  const items = p.editor.project.binItems;
  const ducking = p.editor.project.audioDucking ?? DEFAULT_AUDIO_DUCKING;
  return (
    <div className="studio__workspace">
      <div className="studio__tools-col">
        <ProjectsToolbar snapshot={p.editor} store={p.store} />
        <SiteStudioToolsPanel
          track={p.track}
          item={p.item}
          fpsNum={timeline.fpsNum}
          fpsDen={timeline.fpsDen}
          canExtractAudio={p.canExtractAudio}
          ducking={ducking}
          {...p.inspector}
        />
      </div>
      <div className="studio__stage-col">
        <SiteStudioStagePanel
          aspectId={p.aspectId}
          bridge={p.bridge}
          model={timeline}
          binItems={items}
          selectedTrack={p.track}
          selectedItem={p.item}
          durationFlicks={p.durationFlicks}
          shortcutsOn={p.shortcutsOn}
          onAspectChange={p.onAspectChange}
          onCommitTransform={p.inspector.onCommitTransform}
          onAnnounce={p.onAnnounce}
        />
      </div>
      <div className="studio__media-col">
        <StudioMediaColumn
          editor={p.editor}
          store={p.store}
          selectedClipId={p.selectedClipId}
          activeTab={p.activeBinTab}
          onTabChange={p.onTabChange}
          onSelectClip={p.onSelectClip}
          onAnnounce={p.onAnnounce}
        />
      </div>
      <div className="studio__timeline-col">
        <SiteStudioTimelinePanel
          editor={p.editor}
          store={p.store}
          clockReader={p.bridge.clockReader}
          selectedClipId={p.selectedClipId}
          onSelectClip={p.onSelectClip}
          zoomPxPerSec={p.zoomPxPerSec}
          onZoomChange={p.onZoomChange}
          theme={p.theme}
          onSeekFlicks={(f) => p.bridge.seekToFlicks(f)}
          onDropMedia={(id, f, trackId) => void p.store.addBinItemToTimelineAction(id, f, trackId)}
          onAnnounce={p.onAnnounce}
        />
      </div>
    </div>
  );
}
