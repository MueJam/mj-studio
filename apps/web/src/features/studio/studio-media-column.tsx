import type { StudioBinTab } from "../viewport/types";
import type { EditorSnapshot, StudioEditorStore } from "./editor-store";
import { SiteStudioMediaPanel } from "./studio-media-panel";

export interface StudioMediaColumnProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly selectedMediaId: string | null;
  readonly activeTab: StudioBinTab;
  readonly theme: string;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectMedia: (mediaId: string) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
  readonly getPlayheadFlicks: () => number;
  readonly onAnnounce: (message: string) => void;
}

export default function StudioMediaColumn({
  editor,
  store,
  selectedMediaId,
  activeTab,
  theme,
  onTabChange,
  onSelectMedia,
  onImportFiles,
  getPlayheadFlicks,
  onAnnounce,
}: StudioMediaColumnProps) {
  const timeline = editor.project.timeline;
  return (
    <SiteStudioMediaPanel
      activeTab={activeTab}
      items={editor.project.binItems}
      selectedClipId={selectedMediaId}
      fpsNum={timeline.fpsNum}
      fpsDen={timeline.fpsDen}
      filterText={editor.filterText}
      sortKey={editor.sortKey}
      imports={editor.imports.filter((task) => task.projectId === editor.project.id)}
      theme={theme}
      onTabChange={onTabChange}
      onSelectClip={onSelectMedia}
      onFilterText={store.setFilterText}
      onSortKey={store.setSortKey}
      onImportFiles={onImportFiles}
      onAddToTimeline={(itemId) => {
        const media = editor.project.binItems.find((item) => item.id === itemId);
        // Audio lands at the playhead (stacking/overlapping is allowed); visual media appends.
        const requestedStart =
          media?.kind === "audio" ? Math.max(0, Math.round(getPlayheadFlicks())) : undefined;
        onSelectMedia(itemId);
        void store.addBinItemToTimelineAction(itemId, requestedStart);
        onAnnounce(
          media?.kind === "audio" ? "Added audio at the playhead." : "Added clip to timeline.",
        );
      }}
      onRemoveItem={(itemId) => {
        void store.removeBinItem(itemId);
        onAnnounce("Removed clip from project.");
      }}
    />
  );
}
