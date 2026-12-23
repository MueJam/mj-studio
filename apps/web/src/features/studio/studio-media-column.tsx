import type { StudioBinTab } from "../viewport/types";
import type { EditorSnapshot, StudioEditorStore } from "./editor-store";
import { SiteStudioMediaPanel } from "./studio-media-panel";

export interface StudioMediaColumnProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly selectedClipId: string | null;
  readonly activeTab: StudioBinTab;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectClip: (clipId: string) => void;
  readonly onAnnounce: (message: string) => void;
}

export default function StudioMediaColumn({
  editor,
  store,
  selectedClipId,
  activeTab,
  onTabChange,
  onSelectClip,
  onAnnounce,
}: StudioMediaColumnProps) {
  const timeline = editor.project.timeline;
  return (
    <SiteStudioMediaPanel
      activeTab={activeTab}
      items={editor.project.binItems}
      selectedClipId={selectedClipId}
      fpsNum={timeline.fpsNum}
      fpsDen={timeline.fpsDen}
      filterText={editor.filterText}
      sortKey={editor.sortKey}
      imports={editor.imports.filter((task) => task.projectId === editor.project.id)}
      onTabChange={onTabChange}
      onSelectClip={onSelectClip}
      onFilterText={store.setFilterText}
      onSortKey={store.setSortKey}
      onImportFiles={(files) => void store.importFiles(files)}
      onAddToTimeline={(itemId) => {
        void store.addBinItemToTimelineAction(itemId);
        onAnnounce("Added clip to timeline.");
      }}
      onRemoveItem={(itemId) => {
        void store.removeBinItem(itemId);
        onAnnounce("Removed clip from project.");
      }}
    />
  );
}
