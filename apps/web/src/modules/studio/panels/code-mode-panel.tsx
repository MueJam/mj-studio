"use client";

import { useState } from "react";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Notice } from "../../../components/ui/notice";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "../chrome/copy";

export interface CodeModePanelProps {
  readonly onAnnounce: (message: string) => void;
}

export default function CodeModePanel(_props: CodeModePanelProps) {
  const copy = useStudioCopy();
  const [source, setSource] = useState(copy.panels.codePlaceholder);

  return (
    <section
      className={styles.panelCard}
      aria-label={copy.panels.codeTitle}
      data-testid="studio-code-mode-panel"
    >
      <div className={styles.fieldRow}>
        <strong className="text-small font-semibold text-ink">{copy.panels.codeTitle}</strong>
        <Badge tone="warning">{copy.panels.codeBadge}</Badge>
      </div>
      <Notice tone="warning">{copy.panels.codeHint}</Notice>
      <textarea
        className={styles.codeEditor}
        value={source}
        onChange={(event) => setSource(event.target.value)}
        aria-label={copy.panels.codeTitle}
        data-testid="code-mode-editor"
      />
      <Button type="button" variant="primary" disabled>
        {copy.panels.codeRun}
      </Button>
    </section>
  );
}
