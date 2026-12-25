"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { type KeyboardEvent, type MouseEvent, useMemo, useRef, useState } from "react";
import type {
  IStudioPlaybackBridge,
  StudioTheme,
  StudioTimelineSize,
} from "../../../studio-runtime/stage/types";
import type { EditorSnapshot } from "../../../studio-runtime/store/editor-store-types";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import { useCanvasTimeline } from "../../../studio-runtime/timeline/use-canvas-timeline";
import styles from "../../../styles/studio/studio-timeline.module.css";
import { useStudioCopy } from "../chrome/copy";
import { StudioTimelineBookmarks } from "./studio-timeline-bookmarks";
import { StudioTimelineHeaders } from "./studio-timeline-headers";
import { StudioTimelineResizer } from "./studio-timeline-resizer";
import { StudioTimelineToolbar } from "./studio-timeline-toolbar";

export interface StudioTimelinePanelProps {
  readonly editor: EditorSnapshot;
  readonly bridge: IStudioPlaybackBridge;
  readonly controller: TimelineController;
  readonly selectedClipId: string | null;
  readonly canExtractAudio: boolean;
  readonly snapEnabled: boolean;
  readonly zoomPxPerSec: number;
  readonly timelineSize: StudioTimelineSize;
  readonly theme: StudioTheme;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onZoomChange: (next: number) => void;
  readonly onTimelineSizeChange: (next: StudioTimelineSize) => void;
  readonly onAnnounce: (message: string) => void;
}

export function StudioTimelinePanel(p: StudioTimelinePanelProps) {
  const copy = useStudioCopy();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const menuHostRef = useRef<HTMLDivElement | null>(null);
  const [scrollLeftPx, setScrollLeftPx] = useState(0);
  const model = p.editor.project.timeline;
  const bookmarks = p.editor.project.bookmarks ?? [];

  const options = useMemo(
    () => ({
      zoomPxPerSec: p.zoomPxPerSec,
      scrollLeftPx,
      selectedClipId: p.selectedClipId,
      snapEnabled: p.snapEnabled,
      bookmarks,
    }),
    [bookmarks, p.selectedClipId, p.snapEnabled, p.zoomPxPerSec, scrollLeftPx],
  );

  useCanvasTimeline({
    canvasRef,
    timecodeRef,
    clockReader: p.bridge.clockReader,
    model,
    options,
    theme: p.theme,
    callbacks: {
      onSelectClip: p.onSelectClip,
      onSeekFlicks: (flicks) => p.bridge.seekToFlicks(flicks),
      onMoveClip: p.controller.moveClip,
      onTrimClip: p.controller.trimClip,
      onZoomAtPointer: (zoom) => p.onZoomChange(zoom),
      onScrollChange: setScrollLeftPx,
    },
    onDiscreteSeek: (flicks) => p.bridge.seekToFlicks(flicks),
  });

  function openClipMenu(): void {
    menuHostRef.current?.querySelector("button")?.click();
  }

  function handleCanvasContextMenu(event: MouseEvent<HTMLCanvasElement>): void {
    event.preventDefault();
    openClipMenu();
  }

  function handleCanvasKeyDown(event: KeyboardEvent<HTMLCanvasElement>): void {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      openClipMenu();
    }
  }

  function stepSec(deltaSec: number): void {
    const now = p.bridge.clockReader.getPlayheadFlicks();
    const next = Math.max(0, Math.min(model.durationFlicks, now + deltaSec * FLICKS_PER_SECOND));
    p.bridge.seekToFlicks(next);
  }

  return (
    <section
      className={styles.timeline}
      aria-label={copy.chrome.timelineLabel}
      data-testid="timeline-panel"
      data-timeline-rev={p.editor.timelineRev}
    >
      <StudioTimelineResizer size={p.timelineSize} onChange={p.onTimelineSizeChange} />
      <StudioTimelineToolbar
        bridge={p.bridge}
        controller={p.controller}
        timecodeRef={timecodeRef}
        menuHostRef={menuHostRef}
        canUndo={p.editor.canUndo}
        canRedo={p.editor.canRedo}
        hasSelection={p.selectedClipId !== null}
        canExtractAudio={p.canExtractAudio}
        snapEnabled={p.snapEnabled}
        zoomPxPerSec={p.zoomPxPerSec}
        onStepSec={stepSec}
        onZoomChange={p.onZoomChange}
        onAnnounce={p.onAnnounce}
      />
      <StudioTimelineBookmarks
        bookmarks={bookmarks}
        onSeekFlicks={(flicks) => p.bridge.seekToFlicks(flicks)}
      />
      <div className={styles.body}>
        <StudioTimelineHeaders tracks={model.tracks} controller={p.controller} />
        <div className={styles.canvasWrap}>
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            data-testid="timeline-canvas"
            role="slider"
            aria-valuemin={0}
            aria-valuemax={Math.max(1, model.durationFlicks)}
            aria-valuenow={0}
            tabIndex={0}
            aria-label={copy.chrome.timelineLabel}
            onContextMenu={handleCanvasContextMenu}
            onKeyDown={handleCanvasKeyDown}
          />
        </div>
      </div>
    </section>
  );
}
