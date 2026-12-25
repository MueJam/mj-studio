import { DEFAULT_AUDIO_DUCKING } from "../inspector/ducking-config";
import { X } from "./studio-icons";
import { StudioInspectorPanel } from "./studio-inspector-panel";
import StudioMediaColumn from "./studio-media-column";
import { SiteStudioStagePanel } from "./studio-stage-panel";
import { computeTrackDisplayNames } from "./studio-timeline-header-names";
import { SiteStudioTimelinePanel } from "./studio-timeline-panel";
import type { StudioWorkspaceGridProps } from "./studio-workspace-grid-types";

export type {
  StudioInspectorCallbacks,
  StudioWorkspaceGridProps,
} from "./studio-workspace-grid-types";

export function StudioWorkspaceGrid(p: StudioWorkspaceGridProps) {
  const timeline = p.editor.project.timeline;
  const items = p.editor.project.binItems;
  const ducking = p.editor.project.audioDucking ?? DEFAULT_AUDIO_DUCKING;
  const drawerOpen = p.drawer !== null;
  const trackDisplayName =
    p.track === null ? undefined : computeTrackDisplayNames(timeline.tracks).get(p.track.trackId);
  return (
    <div
      className="studio__workspace"
      data-drawer={p.drawer ?? "none"}
      data-drawer-open={drawerOpen ? "true" : "false"}
      data-timeline-size={p.timelineSize}
    >
      <button
        type="button"
        className="studio__drawer-backdrop"
        aria-label="Close side panel"
        tabIndex={drawerOpen ? 0 : -1}
        onClick={p.onCloseDrawer}
      />

      <section className="studio-panel-frame studio__library-col" aria-label="Media library">
        <button
          type="button"
          className="studio-drawer-close"
          aria-label="Close library panel"
          onClick={p.onCloseDrawer}
        >
          <X />
        </button>
        <StudioMediaColumn
          editor={p.editor}
          store={p.store}
          selectedMediaId={p.selectedMediaId}
          activeTab={p.activeBinTab}
          theme={p.theme}
          {...(p.locale !== undefined ? { locale: p.locale } : {})}
          {...(p.onUploadToCloud !== undefined ? { onUploadToCloud: p.onUploadToCloud } : {})}
          onTabChange={p.onTabChange}
          onSelectMedia={p.onSelectMedia}
          onImportFiles={p.onImportFiles}
          onAspectChange={p.onAspectChange}
          getPlayheadFlicks={() => p.bridge.clockReader.getPlayheadFlicks()}
          onSeekFlicks={(f) => p.bridge.seekToFlicks(f)}
          onAnnounce={p.onAnnounce}
        />
      </section>

      <div className="studio__stage-col">
        <SiteStudioStagePanel
          aspectId={p.aspectId}
          stageWidthPx={p.stageSize.widthPx}
          stageHeightPx={p.stageSize.heightPx}
          bridge={p.bridge}
          model={timeline}
          binItems={items}
          selectedTrack={p.track}
          selectedItem={p.item}
          onCommitTransform={p.inspector.onCommitTransform}
          onAnnounce={p.onAnnounce}
        />
      </div>

      <aside className="studio-panel-frame studio__inspector-col" aria-label="Inspector">
        <button
          type="button"
          className="studio-drawer-close"
          aria-label="Close inspector panel"
          onClick={p.onCloseDrawer}
        >
          <X />
        </button>
        <StudioInspectorPanel
          activeTab={p.inspectorTab}
          aspectId={p.aspectId}
          previewQuality={p.previewQuality}
          stageSize={p.stageSize}
          track={p.track}
          {...(trackDisplayName !== undefined ? { trackDisplayName } : {})}
          item={p.item}
          fpsNum={timeline.fpsNum}
          fpsDen={timeline.fpsDen}
          canExtractAudio={p.canExtractAudio}
          ducking={ducking}
          {...p.inspector}
          onTabChange={p.onInspectorTabChange}
          onAspectChange={p.onAspectChange}
          onPreviewQualityChange={p.onPreviewQualityChange}
        />
      </aside>

      <div className="studio__timeline-col">
        <SiteStudioTimelinePanel
          editor={p.editor}
          store={p.store}
          bridge={p.bridge}
          clockReader={p.bridge.clockReader}
          controller={p.controller}
          actions={p.actions}
          snapEnabled={p.snapEnabled}
          selectedClipId={p.selectedClipId}
          onSelectClip={p.onSelectClip}
          zoomPxPerSec={p.zoomPxPerSec}
          onZoomChange={p.onZoomChange}
          timelineSize={p.timelineSize}
          onTimelineSizeChange={p.onTimelineSizeChange}
          theme={p.theme}
          onSeekFlicks={(f) => p.bridge.seekToFlicks(f)}
          onDropMedia={(id, f, trackId) => void p.store.addBinItemToTimelineAction(id, f, trackId)}
          onAnnounce={p.onAnnounce}
        />
      </div>
    </div>
  );
}
