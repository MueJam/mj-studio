"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { Accordion } from "../../../components/ui/accordion";
import { Button } from "../../../components/ui/button";
import { Notice } from "../../../components/ui/notice";
import type { TimelineItemView, TimelineTrackView } from "../../../studio-runtime/timeline/types";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "./copy";

function formatDuration(flicks: number): string {
  return `${Math.max(0, flicks / FLICKS_PER_SECOND).toFixed(2)}s`;
}

export interface StudioInspectorClipProps {
  readonly track: TimelineTrackView | null;
  readonly item: TimelineItemView | null;
  readonly canExtractAudio: boolean;
  readonly onExtractAudio: () => void;
  readonly onToggleTrackMute: () => void;
}

export function StudioInspectorClip(p: StudioInspectorClipProps) {
  const copy = useStudioCopy();
  if (p.item === null) return <Notice tone="info">{copy.inspector.selectClipPrompt}</Notice>;
  const isTrackMuted = p.track?.muted === true;
  return (
    <div className="flex flex-col gap-3">
      <div className={styles.panelCard}>
        <div className={styles.fieldRow}>
          <span className="text-label text-ink-muted">{copy.inspector.clipLabel}</span>
          <strong className="truncate text-label font-semibold text-ink">{p.item.label}</strong>
        </div>
        <div className={styles.fieldRow}>
          <span className="text-label text-ink-muted">{copy.inspector.trackLabel}</span>
          <span className="text-label font-semibold text-ink">{p.track?.label ?? "—"}</span>
        </div>
        <div className={styles.fieldRow}>
          <span className="text-label text-ink-muted">{copy.inspector.durationLabel}</span>
          <span className="font-mono text-label text-ink">
            {formatDuration(p.item.durationFlicks)}
          </span>
        </div>
        <Button
          type="button"
          variant="secondary"
          className="min-h-9 rounded-full border border-border-subtle px-3 text-small"
          disabled={!p.canExtractAudio}
          onClick={p.onExtractAudio}
        >
          {copy.inspector.extractAudio}
        </Button>
      </div>
      <Accordion
        items={[
          {
            id: "transform",
            title: copy.inspector.transformTitle,
            content: (
              <span className="text-label text-ink-muted">{copy.inspector.speedLabel}: 1.0x</span>
            ),
          },
          {
            id: "audio",
            title: copy.inspector.audioTitle,
            content: (
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-9 rounded-full border border-border-subtle px-3 text-small"
                  aria-pressed={isTrackMuted}
                  onClick={p.onToggleTrackMute}
                >
                  {isTrackMuted ? copy.inspector.soundRemoved : copy.timeline.muteTrack}
                </Button>
                <p className="text-label text-ink-muted">{copy.inspector.duckingNote}</p>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
