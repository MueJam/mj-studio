import { RECIPE_SLUG_REGEX } from "@muejam/sdk";
import { useEffect, useRef } from "react";
import { createRecipeClient } from "../recipes/recipe-client";
import type { StudioAspectId, StudioBinTab } from "../viewport/types";
import type { EditorSnapshot, StudioEditorStore } from "./editor-store";
import { StudioExtraPanelStrip } from "./panels/studio-extra-panel-strip";
import { SiteStudioMediaPanel } from "./studio-media-panel";

export interface StudioMediaColumnProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly selectedMediaId: string | null;
  readonly activeTab: StudioBinTab;
  readonly theme: string;
  readonly locale?: "en" | "ar";
  readonly onUploadToCloud?: (itemId: string) => void;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectMedia: (mediaId: string) => void;
  readonly onImportFiles: (files: readonly File[]) => void;
  readonly onAspectChange?: (aspectId: StudioAspectId) => void;
  readonly getPlayheadFlicks: () => number;
  readonly onSeekFlicks?: (flicks: number) => void;
  readonly onAnnounce: (message: string) => void;
}

export default function StudioMediaColumn(p: StudioMediaColumnProps) {
  const timeline = p.editor.project.timeline;
  const recipeBootRef = useRef(false);

  useEffect(() => {
    if (recipeBootRef.current || typeof window === "undefined") return;
    recipeBootRef.current = true;
    const slug = new URLSearchParams(window.location.search).get("recipe") ?? "";
    if (!RECIPE_SLUG_REGEX.test(slug)) return;
    void createRecipeClient()
      .getPublicBySlug(slug)
      .then(async (recipe) => {
        if (recipe === null) return;
        const ok = await p.store.applyRecipeAction(recipe);
        if (ok) {
          p.onAspectChange?.(recipe.targetAspect as StudioAspectId);
          p.onAnnounce(`Applied shared recipe "${recipe.name}".`);
        }
      });
  }, [p.store, p.onAnnounce, p.onAspectChange]);

  return (
    <>
      <SiteStudioMediaPanel
        activeTab={p.activeTab}
        items={p.editor.project.binItems}
        model={timeline}
        selectedClipId={p.selectedMediaId}
        fpsNum={timeline.fpsNum}
        fpsDen={timeline.fpsDen}
        filterText={p.editor.filterText}
        sortKey={p.editor.sortKey}
        imports={p.editor.imports.filter((task) => task.projectId === p.editor.project.id)}
        theme={p.theme}
        {...(p.locale !== undefined ? { locale: p.locale } : {})}
        {...(p.onUploadToCloud !== undefined ? { onUploadToCloud: p.onUploadToCloud } : {})}
        onTabChange={p.onTabChange}
        onSelectClip={p.onSelectMedia}
        onFilterText={p.store.setFilterText}
        onSortKey={p.store.setSortKey}
        onImportFiles={p.onImportFiles}
        onAddToTimeline={(itemId) => {
          const media = p.editor.project.binItems.find((item) => item.id === itemId);
          const requestedStart =
            media?.kind === "audio" ? Math.max(0, Math.round(p.getPlayheadFlicks())) : undefined;
          p.onSelectMedia(itemId);
          void p.store.addBinItemToTimelineAction(itemId, requestedStart);
          p.onAnnounce(
            media?.kind === "audio" ? "Added audio at the playhead." : "Added clip to timeline.",
          );
        }}
        onRemoveItem={(itemId) => {
          void p.store.removeBinItem(itemId);
          p.onAnnounce("Removed clip from project.");
        }}
        onApplyRoughCut={(updates, hints, label) =>
          p.store.applyRoughCutBatchAction(updates, hints, label)
        }
        onApplyRecipe={async (recipe) => {
          const ok = await p.store.applyRecipeAction(recipe);
          if (ok) p.onAspectChange?.(recipe.targetAspect as StudioAspectId);
          return ok;
        }}
        onApplyBrandKit={(kit) => p.store.applyBrandKitAction(kit)}
        onSeekFlicks={p.onSeekFlicks ?? (() => undefined)}
        onAnnounce={p.onAnnounce}
        codeMode={{
          projectId: p.editor.project.id,
          revision: p.editor.timelineRev,
          components: p.editor.project.components ?? [],
          selectedClipIds: p.selectedMediaId !== null ? [p.selectedMediaId] : [],
          getPlayheadFlicks: p.getPlayheadFlicks,
          onSaveComponents: (components) => p.store.saveComponentsAction(components),
        }}
      />
      <StudioExtraPanelStrip projectTitle={p.editor.project.title} onAnnounce={p.onAnnounce} />
    </>
  );
}
