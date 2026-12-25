"use client";

import {
  Magnet,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { RefObject } from "react";
import type { IStudioPlaybackBridge } from "../../../studio-runtime/stage/types";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import styles from "../../../styles/studio/studio-timeline.module.css";
import { useStudioCopy } from "../chrome/copy";
import { StudioTimelineContextMenu } from "./studio-timeline-context-menu";
import { StudioTransportButton } from "./studio-transport-button";

export interface StudioTimelineToolbarProps {
  readonly bridge: IStudioPlaybackBridge;
  readonly controller: TimelineController;
  readonly timecodeRef: RefObject<HTMLSpanElement | null>;
  readonly menuHostRef: RefObject<HTMLDivElement | null>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasSelection: boolean;
  readonly canExtractAudio: boolean;
  readonly snapEnabled: boolean;
  readonly zoomPxPerSec: number;
  readonly onStepSec: (deltaSec: number) => void;
  readonly onZoomChange: (next: number) => void;
  readonly onAnnounce: (message: string) => void;
}

export function StudioTimelineToolbar(p: StudioTimelineToolbarProps) {
  const copy = useStudioCopy();
  return (
    <div className={styles.toolbar} role="toolbar" aria-label={copy.chrome.timelineLabel}>
      <div className={styles.toolbarGroup}>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.undo}
          disabled={!p.canUndo}
          onClick={p.controller.undo}
        >
          <Undo2 aria-hidden="true" className="size-3.5" />
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.redo}
          disabled={!p.canRedo}
          onClick={p.controller.redo}
        >
          <Redo2 aria-hidden="true" className="size-3.5" />
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.split}
          disabled={!p.hasSelection}
          onClick={p.controller.split}
        >
          <Scissors aria-hidden="true" className="size-3.5" />
          <span>{copy.timeline.split}</span>
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.remove}
          disabled={!p.hasSelection}
          onClick={p.controller.remove}
        >
          <Trash2 aria-hidden="true" className="size-3.5" />
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.snap}
          aria-pressed={p.snapEnabled}
          onClick={p.controller.toggleSnap}
        >
          <Magnet aria-hidden="true" className="size-3.5" />
          <span>{copy.timeline.snap}</span>
        </button>
      </div>

      <div className={styles.toolbarGroup}>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.prevFrame}
          onClick={() => p.onStepSec(-1)}
        >
          <SkipBack aria-hidden="true" className="size-3.5" />
        </button>
        <StudioTransportButton bridge={p.bridge} />
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.nextFrame}
          onClick={() => p.onStepSec(1)}
        >
          <SkipForward aria-hidden="true" className="size-3.5" />
        </button>
        <span ref={p.timecodeRef} className={styles.timecode} data-testid="timeline-timecode">
          00:00:00:00
        </span>
      </div>

      <div className={styles.toolbarGroup}>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.zoomOut}
          onClick={() => p.onZoomChange(Math.max(12, Math.round(p.zoomPxPerSec * 0.8)))}
        >
          <ZoomOut aria-hidden="true" className="size-3.5" />
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          aria-label={copy.timeline.zoomIn}
          onClick={() => p.onZoomChange(Math.min(400, Math.round(p.zoomPxPerSec * 1.25)))}
        >
          <ZoomIn aria-hidden="true" className="size-3.5" />
        </button>
        <StudioTimelineContextMenu
          menuHostRef={p.menuHostRef}
          hasSelection={p.hasSelection}
          canExtractAudio={p.canExtractAudio}
          controller={p.controller}
        />
      </div>
    </div>
  );
}
