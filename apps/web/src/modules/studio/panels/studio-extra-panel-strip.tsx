"use client";

import { Suspense, useState } from "react";
import { Skeleton } from "../../../components/ui/skeleton";
import styles from "../../../styles/studio/studio-panels.module.css";
import { type StudioExtraPanelId, useStudioCopy } from "../chrome/copy";
import { findExtraPanel, STUDIO_EXTRA_PANELS } from "./panel-registry";

export interface StudioExtraPanelStripProps {
  readonly projectTitle: string;
  readonly onAnnounce: (message: string) => void;
}

export function StudioExtraPanelStrip({ projectTitle, onAnnounce }: StudioExtraPanelStripProps) {
  const copy = useStudioCopy();
  const [activeId, setActiveId] = useState<StudioExtraPanelId | null>(null);
  const activeEntry = activeId !== null ? findExtraPanel(activeId) : undefined;
  const ActivePanel = activeEntry?.component;

  return (
    <div className={styles.extraDock} data-testid="studio-extra-panel-strip">
      <div className={styles.extraTabs} role="toolbar" aria-label={copy.media.extraToolsLabel}>
        {STUDIO_EXTRA_PANELS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={styles.extraBtn}
            aria-pressed={activeId === entry.id}
            data-testid={`open-panel-${entry.id}`}
            onClick={() => setActiveId((prev) => (prev === entry.id ? null : entry.id))}
          >
            {copy.panels[entry.id].tab}
          </button>
        ))}
      </div>
      {ActivePanel !== undefined ? (
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <ActivePanel
            projectTitle={projectTitle}
            onAnnounce={onAnnounce}
            onClose={() => setActiveId(null)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
