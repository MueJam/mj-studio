import { type KeyboardEvent, type MouseEvent, useMemo, useRef, useState } from "react";
import { resolveTimelineKeyboard } from "../timeline/timeline-shortcuts";
import { useCanvasTimeline } from "../timeline/use-canvas-timeline";
import { canExtractAudioFromClip } from "./extract-audio-plan";
import { SiteStudioTimelineBody } from "./studio-timeline-body";
import { StudioTimelineContextMenu } from "./studio-timeline-context-menu";
import { SiteStudioTimelineToolbar } from "./studio-timeline-toolbar";
import { createTimelineController, toolbarActionsFromController } from "./timeline-controller";
import { resolveContextMenuClip, type TimelineContextClip } from "./timeline-panel-helpers";
import type { SiteStudioTimelinePanelProps } from "./timeline-panel-types";
import { useTimelineMediaDrop } from "./use-timeline-drop";

export type { SiteStudioTimelinePanelProps } from "./timeline-panel-types";

export function SiteStudioTimelinePanel(props: SiteStudioTimelinePanelProps) {
  const { editor, store, clockReader, selectedClipId, onSelectClip, zoomPxPerSec, theme } = props;
  const model = editor.project.timeline;
  const bookmarks = editor.project.bookmarks ?? [];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [menuClip, setMenuClip] = useState<TimelineContextClip | null>(null);
  const controller = createTimelineController({
    store,
    clockReader,
    selectedClipId,
    onSelectClip,
    onSeekFlicks: props.onSeekFlicks,
    onAnnounce: props.onAnnounce,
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
  const { cancelDrag } = useCanvasTimeline({
    canvasRef,
    timecodeRef,
    clockReader,
    model,
    options,
    theme,
    callbacks: {
      onSelectClip,
      onSeekFlicks: props.onSeekFlicks,
      onMoveClip: controller.moveClip,
      onTrimClip: controller.trimClip,
    },
    onDiscreteSeek: props.onSeekFlicks,
  });
  const drop = useTimelineMediaDrop({
    model,
    zoomPxPerSec,
    canvasRef,
    onDropMedia: props.onDropMedia,
  });
  const clipCount = model.tracks.reduce((count, track) => count + track.items.length, 0);
  const actions = toolbarActionsFromController(controller);
  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>): void => {
    const command = resolveTimelineKeyboard(event, selectedClipId);
    if (command === null) return;
    event.preventDefault();
    if (command.kind === "escape") {
      cancelDrag();
      setMenuClip(null);
    }
    controller.handleKeyboard(command);
  };
  const handleContextMenu = (event: MouseEvent<HTMLCanvasElement>): void => {
    const hit = resolveContextMenuClip(event, canvasRef.current, model, zoomPxPerSec);
    if (hit === null) {
      setMenuClip(null);
      return;
    }
    event.preventDefault();
    onSelectClip(hit.id);
    setMenuClip(hit);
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
        canExtractAudio={canExtractAudioFromClip(model, selectedClipId)}
        zoomPxPerSec={zoomPxPerSec}
        timecodeRef={timecodeRef}
        onZoomChange={props.onZoomChange}
        actions={actions}
      />
      {menuClip ? (
        <StudioTimelineContextMenu
          clipLabel={menuClip.label}
          canExtractAudio={canExtractAudioFromClip(model, menuClip.id)}
          actions={actions}
          onClose={() => setMenuClip(null)}
        />
      ) : null}
      <SiteStudioTimelineBody
        model={model}
        bookmarks={bookmarks}
        selectedClipId={selectedClipId}
        zoomPxPerSec={zoomPxPerSec}
        canvasRef={canvasRef}
        controller={controller}
        onSeekFlicks={props.onSeekFlicks}
        onSelectClip={onSelectClip}
        onKeyDown={handleKeyDown}
        onContextMenu={handleContextMenu}
      />
    </section>
  );
}
