import { filterAndSortMedia } from "../media-bin/media-filter";
import MediaImportToolbar from "../media-bin/media-import-toolbar";
import MediaItemList from "../media-bin/media-item-list";
import type { BinSortKey } from "../projects/project-model";
import type { StudioBinTab, StudioMediaBinItem } from "../viewport/types";
import type { ImportTaskStatus } from "./editor-store";
import StudioBinTabs from "./studio-bin-tabs";
import { BookOpen, FileText, Search } from "./studio-icons";

export interface SiteStudioMediaPanelProps {
  readonly activeTab: StudioBinTab;
  readonly items: readonly StudioMediaBinItem[];
  readonly selectedClipId: string | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly filterText: string;
  readonly sortKey: BinSortKey;
  readonly imports: readonly ImportTaskStatus[];
  readonly theme?: string;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectClip: (clipId: string) => void;
  readonly onFilterText: (value: string) => void;
  readonly onSortKey: (value: BinSortKey) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
  readonly onAddToTimeline: (itemId: string) => void;
  readonly onRemoveItem: (itemId: string) => void;
}

function countLabel(visible: number, total: number): string {
  if (visible === total) return `${total} ${total === 1 ? "asset" : "assets"}`;
  return `${visible} of ${total}`;
}

function LibraryPlaceholder({ tab }: { readonly tab: Exclude<StudioBinTab, "media"> }) {
  const transcript = tab === "transcript";
  return (
    <div className="studio-library-empty">
      <span className="studio-library-empty__icon">{transcript ? <FileText /> : <BookOpen />}</span>
      <h3>
        {transcript ? "Transcript editing is not connected yet" : "Recipes are not connected yet"}
      </h3>
      <p>
        {transcript
          ? "Once the transcript workspace ships, words and silence edits will land here. Timeline editing works normally meanwhile."
          : "Public JSON recipes and reusable brand kits will appear here once their workspace is connected."}
      </p>
    </div>
  );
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
  theme,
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
    <div className="studio__bin studio-library">
      <div className="studio__bin-head studio-library__head">
        <label className="studio-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            name="media-filter"
            placeholder="Search media…"
            aria-label="Filter media"
            maxLength={80}
            value={filterText}
            onChange={(event) => onFilterText(event.target.value)}
          />
        </label>
        <div className="studio-library__tabs-row">
          <StudioBinTabs activeTab={activeTab} onTabChange={onTabChange} />
          <span className="studio__bin-count">
            {activeTab === "media" ? countLabel(visibleItems.length, items.length) : "Preview"}
          </span>
        </div>
      </div>
      <div className="studio__bin-scroll">
        <div
          id={`bin-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`bin-tab-${activeTab}`}
          className="studio-bin-panel"
        >
          {activeTab === "media" ? (
            <>
              <MediaImportToolbar
                sortKey={sortKey}
                imports={imports}
                onSortKey={onSortKey}
                onImportFiles={onImportFiles}
              />
              {visibleItems.length === 0 ? (
                <p className="studio-bin-empty">
                  {items.length === 0
                    ? "No media yet. Import a video, audio clip or image, or drop files anywhere in the window."
                    : "No clips match that search. Try another title or clear the field."}
                </p>
              ) : (
                <MediaItemList
                  items={visibleItems}
                  selectedClipId={selectedClipId}
                  fpsNum={fpsNum}
                  fpsDen={fpsDen}
                  theme={theme}
                  onSelectClip={onSelectClip}
                  onAddToTimeline={onAddToTimeline}
                  onRemoveItem={onRemoveItem}
                />
              )}
              <p className="studio-library__hint">
                Drag a card onto the timeline, or use + to append it.
              </p>
            </>
          ) : (
            <LibraryPlaceholder tab={activeTab} />
          )}
        </div>
      </div>
    </div>
  );
}
