"use client";

import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Notice } from "../../../components/ui/notice";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "../chrome/copy";

export interface TranscriptPanelProps {
  readonly onAnnounce: (message: string) => void;
}

export default function TranscriptPanel({ onAnnounce }: TranscriptPanelProps) {
  const copy = useStudioCopy();
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  function handlePreview(): void {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      setStatus(copy.panels.transcriptHint);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const count = Array.isArray(parsed) ? parsed.length : 1;
      const msg = `${copy.panels.transcriptTitle}: ${count}`;
      setStatus(msg);
      onAnnounce(msg);
    } catch {
      setStatus(copy.panels.transcriptHint);
    }
  }

  return (
    <section
      className={styles.panelCard}
      aria-label={copy.panels.transcriptTitle}
      data-testid="studio-transcript-panel"
    >
      <strong className="text-small font-semibold text-ink">{copy.panels.transcriptTitle}</strong>
      <p className="text-label text-ink-muted">{copy.panels.transcriptHint}</p>
      <textarea
        className={styles.codeEditor}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder='[{"startSec":0,"endSec":2.5,"text":"..."}]'
        aria-label={copy.panels.transcriptTitle}
      />
      <Button type="button" variant="secondary" onClick={handlePreview}>
        {copy.panels.transcriptCompile}
      </Button>
      {status !== null ? <Notice tone="info">{status}</Notice> : null}
    </section>
  );
}
