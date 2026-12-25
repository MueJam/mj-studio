"use client";

import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Notice } from "../../../components/ui/notice";
import styles from "../../../styles/studio/studio-panels.module.css";
import { type StudioExtraPanelId, useStudioCopy } from "../chrome/copy";

export interface StudioExtraPanelProps {
  readonly projectTitle: string;
  readonly onAnnounce: (message: string) => void;
  readonly onClose: () => void;
}

export function ExtraPanelShell({
  id,
  projectTitle,
  onClose,
}: {
  readonly id: StudioExtraPanelId;
  readonly projectTitle: string;
  readonly onClose: () => void;
}) {
  const copy = useStudioCopy();
  const panel = copy.panels[id];
  const isLocal = id === "thumbnail";
  return (
    <section
      className={styles.panelCard}
      aria-label={panel.title}
      data-testid={`studio-panel-${id}`}
    >
      <div className={styles.fieldRow}>
        <strong className="text-small font-semibold text-ink">{panel.title}</strong>
        <Badge tone={isLocal ? "info" : "warning"}>{panel.statusBadge}</Badge>
      </div>
      <p className="text-label text-ink-muted">{panel.description}</p>
      <Notice tone="info">{`${projectTitle}: ${panel.note}`}</Notice>
      <div>
        <Button type="button" variant="secondary" onClick={onClose}>
          {copy.chrome.close}
        </Button>
      </div>
    </section>
  );
}
