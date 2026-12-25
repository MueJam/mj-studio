"use client";

import { lazy, Suspense } from "react";
import { Skeleton } from "../../../components/ui/skeleton";
import type { StudioBinTab, StudioMediaBinItem } from "../../../studio-runtime/stage/types";
import styles from "../../../styles/studio/studio-panels.module.css";
import { StudioExtraPanelStrip } from "../panels/studio-extra-panel-strip";
import { useStudioCopy } from "./copy";
import { StudioMediaBin } from "./studio-media-bin";

const LazyTranscriptPanel = lazy(() => import("../panels/transcript-panel"));
const LazyRecipesPanel = lazy(() => import("../panels/recipes-panel"));
const LazyCodeModePanel = lazy(() => import("../panels/code-mode-panel"));

export interface StudioMediaColumnProps {
  readonly projectTitle: string;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly activeTab: StudioBinTab;
  readonly selectedMediaId: string | null;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectMedia: (id: string) => void;
  readonly onAppendMedia: (item: StudioMediaBinItem) => void;
  readonly onImportFiles: (files: readonly File[]) => Promise<void>;
  readonly onUploadToCloud?: (item: StudioMediaBinItem) => void;
  readonly onAnnounce: (message: string) => void;
}

export function StudioMediaColumn(p: StudioMediaColumnProps) {
  const copy = useStudioCopy();
  const tabs: readonly { readonly id: StudioBinTab; readonly label: string }[] = [
    { id: "media", label: copy.media.tabMedia },
    { id: "transcript", label: copy.media.tabTranscript },
    { id: "recipes", label: copy.media.tabRecipes },
    { id: "code", label: copy.media.tabCode },
  ];

  return (
    <section className={styles.panelColumn} aria-label={copy.chrome.mediaLibraryLabel}>
      <div className={styles.tabBar} role="tablist" aria-label={copy.chrome.mediaLibraryLabel}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className={styles.tabBtn}
            aria-selected={p.activeTab === tab.id}
            data-testid={`media-tab-${tab.id}`}
            onClick={() => p.onTabChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className={styles.panelScroll}>
        {p.activeTab === "transcript" ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <LazyTranscriptPanel onAnnounce={p.onAnnounce} />
          </Suspense>
        ) : p.activeTab === "recipes" ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <LazyRecipesPanel onAnnounce={p.onAnnounce} />
          </Suspense>
        ) : p.activeTab === "code" ? (
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <LazyCodeModePanel onAnnounce={p.onAnnounce} />
          </Suspense>
        ) : (
          <StudioMediaBin
            binItems={p.binItems}
            selectedMediaId={p.selectedMediaId}
            onSelectMedia={p.onSelectMedia}
            onAppendMedia={p.onAppendMedia}
            onImportFiles={p.onImportFiles}
            {...(p.onUploadToCloud !== undefined ? { onUploadToCloud: p.onUploadToCloud } : {})}
          />
        )}
      </div>

      <StudioExtraPanelStrip projectTitle={p.projectTitle} onAnnounce={p.onAnnounce} />
    </section>
  );
}
