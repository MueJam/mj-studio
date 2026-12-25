import { Suspense, useState } from "react";
import { useStudioCopy } from "../studio-copy";
import { findExtraPanel, STUDIO_EXTRA_PANELS, type StudioExtraPanelId } from "./panel-registry";

export interface StudioExtraPanelStripProps {
  readonly projectTitle: string;
  readonly onAnnounce: (message: string) => void;
}

export function StudioExtraPanelStrip(p: StudioExtraPanelStripProps) {
  const copy = useStudioCopy();
  const [activeId, setActiveId] = useState<StudioExtraPanelId | null>(null);
  const activeEntry = activeId !== null ? findExtraPanel(activeId) : undefined;
  const ActivePanel = activeEntry?.component;

  return (
    <div className="studio-extra-dock" data-testid="studio-extra-panel-strip">
      <div className="studio-extra-dock__tabs" role="toolbar" aria-label="Studio tools">
        {STUDIO_EXTRA_PANELS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="studio-panel-btn"
            aria-pressed={activeId === entry.id}
            data-testid={`open-panel-${entry.id}`}
            onClick={() => setActiveId((prev) => (prev === entry.id ? null : entry.id))}
          >
            {copy.panels[entry.id]}
          </button>
        ))}
      </div>
      {ActivePanel !== undefined ? (
        <Suspense fallback={<p className="studio-panel-note">Loading panel…</p>}>
          <ActivePanel
            projectTitle={p.projectTitle}
            onAnnounce={p.onAnnounce}
            onClose={() => setActiveId(null)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
