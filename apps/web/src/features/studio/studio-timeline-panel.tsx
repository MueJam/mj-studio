import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { resolveTimelineKeyboard } from "../timeline/timeline-shortcuts";
import { useCanvasTimeline } from "../timeline/use-canvas-timeline";
import { SiteStudioTimelineBookmarks } from "./studio-timeline-bookmarks";
import { SiteStudioTimelineHeaders } from "./studio-timeline-headers";
import { SiteStudioTimelineMirror } from "./studio-timeline-mirror";
import { SiteStudioTimelineToolbar } from "./studio-timeline-toolbar";
import { createTimelineController, toolbarActionsFromController } from "./timeline-controller";
import type { SiteStudioTimelinePanelProps } from "./timeline-panel-types";
import { useTimelineMediaDrop } from "./use-timeline-drop";

export type { SiteStudioTimelinePanelProps } from "./timeline-panel-types";

export function SiteStudioTimelinePanel(props: SiteStudioTimelinePanelProps) {
  const {
    editor,
    store,
    clockReader,
    selectedClipId,
    onSelectClip,
    zoomPxPerSec,
    theme,
    onSeekFlicks,
    onDropMedia,
    onAnnounce,
  } = props;
  const model = editor.project.timeline;
  const bookmarks = editor.project.bookmarks ?? [];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const controller = createTimelineController({
    store,
    clockReader,
    selectedClipId,
    onSelectClip,
    onSeekFlicks,
    onAnnounce,
    snapEnabled,
    setSnapEnabled,
  });
  const options = useMemo(
    () => ({
      zoomPxPerSec,
      scrollLeftPx: 0,
      selectedClipId,
      selectedClipIds: selectedClipId === null ? [] : [selectedClipId],
      snapEnabled,
      bookmarks,
    }),
    [zoomPxPerSec, selectedClipId, snapEnabled, bookmarks],
  );
  const callbacks = {
    onSelectClip,
    onSeekFlicks,
    onMoveClip: controller.moveClip,
    onTrimClip: controller.trimClip,
  };
  const { cancelDrag } = useCanvasTimeline({
    canvasRef,
    timecodeRef,
    clockReader,
    model,
    options,
    theme,
    callbacks,
    onDiscreteSeek: onSeekFlicks,
  });
  const drop = useTimelineMediaDrop({ model, zoomPxPerSec, canvasRef, onDropMedia });
  const clipCount = model.tracks.reduce((count, track) => count + track.items.length, 0);
  const actions = toolbarActionsFromController(controller);
  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>): void => {
    const command = resolveTimelineKeyboard(event, selectedClipId);
    if (command === null) return;
    event.preventDefault();
    if (command.kind === "escape") cancelDrag();
    controller.handleKeyboard(command);
  };

  return (
    <section
      className="studio__timeline"
      aria-label="Timeline"
      data-testid="timeline-panel"
      data-clip-count={clipCount}
      data-drop-active={drop.dropActive ? "true" : "false"}
      data-kernel-kind={editor.kernelKind}
      data-timeline-rev={editor.timelineRev}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
    >
      <SiteStudioTimelineToolbar
        model={model}
        selectedClipId={selectedClipId}
        canUndo={editor.canUndo}
        canRedo={editor.canRedo}
        snapEnabled={snapEnabled}
        zoomPxPerSec={zoomPxPerSec}
        timecodeRef={timecodeRef}
        onZoomChange={props.onZoomChange}
        actions={actions}
      />
      <SiteStudioTimelineBookmarks
        bookmarks={bookmarks}
        fpsNum={model.fpsNum}
        fpsDen={model.fpsDen}
        onSeekFlicks={onSeekFlicks}
        onRemoveBookmark={controller.removeBookmark}
      />
      <div className="studio__timeline-body">
        <SiteStudioTimelineHeaders
          tracks={model.tracks}
          onToggleMute={controller.toggleMute}
          onToggleLock={controller.toggleLock}
          onToggleHidden={controller.toggleHidden}
          onRemoveTrack={controller.removeTrack}
        />
        <div className="studio__tl-lanes">
          <canvas
            id="timeline-canvas"
            ref={canvasRef}
            className="studio-timeline-canvas"
            data-testid="timeline-canvas"
            data-zoom={zoomPxPerSec}
            tabIndex={0}
            role="slider"
            aria-label="Timeline playhead"
            aria-valuemin={0}
            aria-valuemax={model.durationFlicks}
            aria-valuenow={0}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
      <SiteStudioTimelineMirror
        model={model}
        bookmarks={bookmarks}
        selectedClipId={selectedClipId}
        onSelectClip={onSelectClip}
      />
    </section>
  );
}
