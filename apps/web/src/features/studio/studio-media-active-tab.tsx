import type { BrandKit, EditingRecipe } from "@muejam/sdk";
import MediaImportToolbar from "../media-bin/media-import-toolbar";
import MediaItemList from "../media-bin/media-item-list";
import { RecipesPanel } from "../recipes/recipes-panel";
import type { TimelineItemView } from "../timeline/types";
import { TranscriptPanel } from "../transcript/transcript-panel";
import type { StudioMediaBinItem } from "../viewport/types";
import { StudioMediaCodeTab } from "./studio-media-code-tab";
import type { SiteStudioMediaPanelProps } from "./studio-media-panel";

export function countLabel(visible: number, total: number): string {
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

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: tab dispatcher
export function renderActiveTab(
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
  if (p.activeTab === "code") {
    return (
      <StudioMediaCodeTab
        codeMode={p.codeMode}
        model={p.model}
        items={p.items}
        onAnnounce={p.onAnnounce ?? (() => undefined)}
      />
    );
  }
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
