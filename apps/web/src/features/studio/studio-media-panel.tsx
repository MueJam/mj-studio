import { filterAndSortMedia } from "../media-bin/media-filter";
import MediaImportToolbar from "../media-bin/media-import-toolbar";
import MediaItemList from "../media-bin/media-item-list";
import type { BinSortKey } from "../projects/project-model";
import type { StudioBinTab, StudioMediaBinItem } from "../viewport/types";
import type { ImportTaskStatus } from "./editor-store";
import StudioBinTabs from "./studio-bin-tabs";

export interface SiteStudioMediaPanelProps {
  readonly activeTab: StudioBinTab;
  readonly items: readonly StudioMediaBinItem[];
  readonly selectedClipId: string | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly filterText: string;
  readonly sortKey: BinSortKey;
  readonly imports: readonly ImportTaskStatus[];
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectClip: (clipId: string) => void;
  readonly onFilterText: (value: string) => void;
  readonly onSortKey: (value: BinSortKey) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
  readonly onAddToTimeline: (itemId: string) => void;
  readonly onRemoveItem: (itemId: string) => void;
}

export function SiteStudioMediaPanel({
  activeTab,
  items,
  selectedClipId,
  fpsNum,
  fpsDen,
  filterText,
  sortKey,
  imports,
  onTabChange,
  onSelectClip,
  onFilterText,
  onSortKey,
  onImportFiles,
  onAddToTimeline,
  onRemoveItem,
}: SiteStudioMediaPanelProps) {
  const visibleItems = filterAndSortMedia(items, filterText, sortKey);
  return (
    <div className="studio__bin">
      <header className="studio__bin-head">
        <div className="studio__bin-title-row">
          <h2 className="studio__panel-title">Media</h2>
          <span className="studio__bin-count">
            {visibleItems.length === items.length
              ? `${items.length} clips`
              : `${visibleItems.length} of ${items.length} clips`}
          </span>
        </div>
      </header>
      <div className="studio__bin-scroll">
        <StudioBinTabs activeTab={activeTab} onTabChange={onTabChange} />
        <div
          id={`bin-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`bin-tab-${activeTab}`}
          className="studio-bin-panel"
        >
          {activeTab === "media" ? (
            <>
              <MediaImportToolbar
                filterText={filterText}
                sortKey={sortKey}
                imports={imports}
                onFilterText={onFilterText}
                onSortKey={onSortKey}
                onImportFiles={onImportFiles}
              />
              {visibleItems.length === 0 ? (
                <p className="studio-bin-empty">
                  {items.length === 0
                    ? "No media yet. Import a video, audio clip or image to start editing."
                    : "No clips match that filter."}
                </p>
              ) : (
                <MediaItemList
                  items={visibleItems}
                  selectedClipId={selectedClipId}
                  fpsNum={fpsNum}
                  fpsDen={fpsDen}
                  onSelectClip={onSelectClip}
                  onAddToTimeline={onAddToTimeline}
                  onRemoveItem={onRemoveItem}
                />
              )}
            </>
          ) : (
            <p className="studio-bin-empty">
              {activeTab === "transcript"
                ? "Transcript rough-cut and silence editing arrive with T-019/T-031."
                : "JSON Recipes and Brand Kits arrive with T-031."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
