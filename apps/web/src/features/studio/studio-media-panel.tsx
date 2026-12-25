import type { BrandKit, EditingRecipe } from "@muejam/sdk";
import { filterAndSortMedia } from "../media-bin/media-filter";
import type { BinSortKey } from "../projects/project-model";
import type { ReplaceTrackUpdate } from "../timeline/kernel-types";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import type { StudioBinTab, StudioMediaBinItem } from "../viewport/types";
import type { ImportTaskStatus } from "./editor-store";
import StudioBinTabs from "./studio-bin-tabs";
import { useStudioCopy } from "./studio-copy";
import { Search } from "./studio-icons";
import { renderActiveTab } from "./studio-media-active-tab";
import type { StudioCodeTabConfig } from "./studio-media-code-tab";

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
  readonly locale?: "en" | "ar";
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectClip: (clipId: string) => void;
  readonly onFilterText: (value: string) => void;
  readonly onSortKey: (value: BinSortKey) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
  readonly onAddToTimeline: (itemId: string) => void;
  readonly onRemoveItem: (itemId: string) => void;
  readonly onUploadToCloud?: (itemId: string) => void;
  readonly onApplyRoughCut?: (
    updates: readonly ReplaceTrackUpdate[],
    hints: Readonly<Record<string, Partial<TimelineItemView>>>,
    label: string,
  ) => Promise<boolean>;
  readonly onApplyRecipe?: (recipe: EditingRecipe) => Promise<boolean>;
  readonly onApplyBrandKit?: (kit: BrandKit) => Promise<boolean>;
  readonly onSeekFlicks?: (flicks: number) => void;
  readonly onAnnounce?: (message: string) => void;
  readonly codeMode?: StudioCodeTabConfig;
}

export function SiteStudioMediaPanel(p: SiteStudioMediaPanelProps) {
  const copy = useStudioCopy();
  const visibleItems = filterAndSortMedia(p.items, p.filterText, p.sortKey);
  return (
    <div className="studio__bin studio-library">
      <div className="studio__bin-head studio-library__head">
        {p.activeTab === "media" ? (
          <label className="studio-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              name="media-filter"
              placeholder={copy.searchMedia}
              aria-label={copy.searchMedia}
              maxLength={80}
              value={p.filterText}
              onChange={(event) => p.onFilterText(event.target.value)}
            />
          </label>
        ) : null}
        <div className="studio-library__tabs-row">
          <StudioBinTabs activeTab={p.activeTab} onTabChange={p.onTabChange} />
          {p.activeTab === "media" ? (
            <span className="studio__bin-count">
              {copy.assetsCount(visibleItems.length, p.items.length)}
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
