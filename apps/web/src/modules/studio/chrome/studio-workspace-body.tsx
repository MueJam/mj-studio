"use client";

import type {
  IStudioPlaybackBridge,
  StudioMediaBinItem,
} from "../../../studio-runtime/stage/types";
import type { StudioEditorStore } from "../../../studio-runtime/store/editor-store";
import type { EditorSnapshot } from "../../../studio-runtime/store/editor-store-types";
import { canExtractAudioFromClip } from "../../../studio-runtime/store/extract-audio-plan";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import { findClipLocation } from "../../../studio-runtime/timeline/timeline-queries";
import styles from "../../../styles/studio/studio-layout.module.css";
import { StudioTimelinePanel } from "../timeline/studio-timeline-panel";
import { StudioInspectorPanel } from "./studio-inspector-panel";
import { StudioMediaColumn } from "./studio-media-column";
import { resolveStageDims } from "./studio-shell-utils";
import { StudioStagePanel } from "./studio-stage-panel";
import type { useStudioChromeState } from "./use-studio-chrome-state";

export interface StudioWorkspaceBodyProps {
  readonly store: StudioEditorStore;
  readonly editor: EditorSnapshot;
  readonly bridge: IStudioPlaybackBridge;
  readonly controller: TimelineController;
  readonly state: ReturnType<typeof useStudioChromeState>;
  readonly onImportFiles: (files: readonly File[]) => Promise<void>;
  readonly onUploadToCloud?: (item: StudioMediaBinItem, store: StudioEditorStore) => void;
}

export function StudioWorkspaceBody(p: StudioWorkspaceBodyProps) {
  const timeline = p.editor.project.timeline;
  const loc = p.state.selectedClipId ? findClipLocation(timeline, p.state.selectedClipId) : null;
  const dims = resolveStageDims(p.state.aspectId, p.state.previewQuality);
  const canExtract = canExtractAudioFromClip(timeline, p.state.selectedClipId);

  return (
    <main className={styles.grid} data-timeline-size={p.state.timelineSize}>
      <div className={styles.libraryCol}>
        <StudioMediaColumn
          projectTitle={p.editor.project.title}
          binItems={p.editor.project.binItems}
          activeTab={p.state.activeBinTab}
          selectedMediaId={p.state.selectedMediaId}
          onTabChange={p.state.setActiveBinTab}
          onSelectMedia={p.state.setSelectedMediaId}
          onAppendMedia={(item) => void p.store.addBinItemToTimelineAction(item.id)}
          onImportFiles={p.onImportFiles}
          {...(p.onUploadToCloud !== undefined
            ? { onUploadToCloud: (item: StudioMediaBinItem) => p.onUploadToCloud?.(item, p.store) }
            : {})}
          onAnnounce={p.state.announce}
        />
      </div>
      <div className={styles.stageCol}>
        <StudioStagePanel
          aspectId={p.state.aspectId}
          stageWidthPx={dims.widthPx}
          stageHeightPx={dims.heightPx}
          bridge={p.bridge}
          model={timeline}
          binItems={p.editor.project.binItems}
          selectedTrack={loc?.track ?? null}
          selectedItem={loc?.item ?? null}
          onCommitTransform={(id, next) => void p.store.setClipTransformValuesAction(id, next)}
          onAnnounce={p.state.announce}
        />
      </div>
      <div className={styles.inspectorCol}>
        <StudioInspectorPanel
          activeTab={p.state.inspectorTab}
          aspectId={p.state.aspectId}
          previewQuality={p.state.previewQuality}
          track={loc?.track ?? null}
          item={loc?.item ?? null}
          canExtractAudio={canExtract}
          onTabChange={p.state.setInspectorTab}
          onAspectChange={p.state.setAspectId}
          onPreviewQualityChange={p.state.setPreviewQuality}
          onExtractAudio={p.controller.extractAudio}
          onToggleTrackMute={() => {
            if (loc !== null) p.controller.toggleMute(loc.track.trackId);
          }}
        />
      </div>
      <div className={styles.timelineCol}>
        <StudioTimelinePanel
          editor={p.editor}
          bridge={p.bridge}
          controller={p.controller}
          selectedClipId={p.state.selectedClipId}
          canExtractAudio={canExtract}
          snapEnabled={p.state.snapEnabled}
          zoomPxPerSec={p.state.zoomPxPerSec}
          timelineSize={p.state.timelineSize}
          theme={p.state.theme}
          onSelectClip={p.state.setSelectedClipId}
          onZoomChange={p.state.setZoomPxPerSec}
          onTimelineSizeChange={p.state.setTimelineSize}
          onAnnounce={p.state.announce}
        />
      </div>
    </main>
  );
}
