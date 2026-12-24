import type { BrandKit, EditingRecipe } from "@muejam/sdk";
import { filterAndSortMedia } from "../media-bin/media-filter";
import MediaImportToolbar from "../media-bin/media-import-toolbar";
import MediaItemList from "../media-bin/media-item-list";
import type { BinSortKey } from "../projects/project-model";
import { RecipesPanel } from "../recipes/recipes-panel";
import type { ReplaceTrackUpdate } from "../timeline/kernel-types";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import { TranscriptPanel } from "../transcript/transcript-panel";
import type { StudioBinTab, StudioMediaBinItem } from "../viewport/types";
import type { ImportTaskStatus } from "./editor-store";
import StudioBinTabs from "./studio-bin-tabs";
import { Search } from "./studio-icons";

export interface SiteStudioMediaPanelProps {
  readonly activeTab: StudioBinTab;
  readonly items: readonly StudioMediaBinItem[];
  readonly model?: TimelineViewModel;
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
  readonly onApplyRoughCut?: (
    updates: readonly ReplaceTrackUpdate[],
    hints: Readonly<Record<string, Partial<TimelineItemView>>>,
    label: string,
  ) => Promise<boolean>;
  readonly onApplyRecipe?: (recipe: EditingRecipe) => Promise<boolean>;
  readonly onApplyBrandKit?: (kit: BrandKit) => Promise<boolean>;
  readonly onSeekFlicks?: (flicks: number) => void;
  readonly onAnnounce?: (message: string) => void;
}

function countLabel(visible: number, total: number): string {
  if (visible === total) return `${total} ${total === 1 ? "asset" : "assets"}`;
  return `${visible} of ${total}`;
}

function renderRecipesTab(p: SiteStudioMediaPanelProps) {
  return (
    <RecipesPanel
      onApplyRecipe={p.onApplyRecipe ?? (async () => false)}
      {...(p.onApplyBrandKit !== undefined ? { onApplyBrandKit: p.onApplyBrandKit } : {})}
      onAnnounce={p.onAnnounce ?? (() => undefined)}
    />
  );
}

function renderActiveTab(
  p: SiteStudioMediaPanelProps,
  visibleItems: readonly StudioMediaBinItem[],
) {
  if (p.activeTab === "transcript" && p.model !== undefined && p.onApplyRoughCut !== undefined) {
    return (
      <TranscriptPanel
        model={p.model}
        onApplyBatch={p.onApplyRoughCut}
        onSeekFlicks={p.onSeekFlicks ?? (() => undefined)}
        onAnnounce={p.onAnnounce ?? (() => undefined)}
      />
    );
  }
  if (p.activeTab === "recipes" && p.onApplyRecipe !== undefined) return renderRecipesTab(p);
  return (
    <>
      <MediaImportToolbar
        sortKey={p.sortKey}
        imports={p.imports}
        onSortKey={p.onSortKey}
        onImportFiles={p.onImportFiles}
      />
      {visibleItems.length === 0 ? (
        <p className="studio-bin-empty">
          {p.items.length === 0
            ? "No media yet. Import a video, audio clip or image, or drop files anywhere in the window."
            : "No clips match that search. Try another title or clear the field."}
        </p>
      ) : (
        <MediaItemList
          items={visibleItems}
          selectedClipId={p.selectedClipId}
          fpsNum={p.fpsNum}
          fpsDen={p.fpsDen}
          theme={p.theme}
          onSelectClip={p.onSelectClip}
          onAddToTimeline={p.onAddToTimeline}
          onRemoveItem={p.onRemoveItem}
        />
      )}
      <p className="studio-library__hint">Drag a card onto the timeline, or use + to append it.</p>
    </>
  );
}

export function SiteStudioMediaPanel(p: SiteStudioMediaPanelProps) {
  const visibleItems = filterAndSortMedia(p.items, p.filterText, p.sortKey);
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
            value={p.filterText}
            onChange={(event) => p.onFilterText(event.target.value)}
          />
        </label>
        <div className="studio-library__tabs-row">
          <StudioBinTabs activeTab={p.activeTab} onTabChange={p.onTabChange} />
          {p.activeTab === "media" ? (
            <span className="studio__bin-count">
              {countLabel(visibleItems.length, p.items.length)}
            </span>
          ) : null}
        </div>
      </div>
      <div className="studio__bin-scroll">
        <div
          id={`bin-panel-${p.activeTab}`}
          role="tabpanel"
          aria-labelledby={`bin-tab-${p.activeTab}`}
          className="studio-bin-panel"
        >
          {renderActiveTab(p, visibleItems)}
        </div>
      </div>
    </div>
  );
}
