import { useRef, useState } from "react";
import { useCanvasTimeline } from "../timeline/use-canvas-timeline";
import { canExtractAudioFromClip } from "./extract-audio-plan";
import { SiteStudioTimelineBody } from "./studio-timeline-body";
import { StudioTimelineContextMenu } from "./studio-timeline-context-menu";
import { StudioTimelineResizer } from "./studio-timeline-resizer";
import { SiteStudioTimelineToolbar } from "./studio-timeline-toolbar";
import { createCanvasInputHandlers, createTransportHandlers } from "./timeline-panel-actions";
import type { TimelineContextClip } from "./timeline-panel-helpers";
import type { SiteStudioTimelinePanelProps } from "./timeline-panel-types";
import { useBridgePlaying } from "./use-bridge-playing";
import { useTimelineMediaDrop } from "./use-timeline-drop";
import { useTimelineRenderOptions } from "./use-timeline-render-options";
import { useTimelineViewport } from "./use-timeline-viewport";

export type { SiteStudioTimelinePanelProps } from "./timeline-panel-types";

export function SiteStudioTimelinePanel(props: SiteStudioTimelinePanelProps) {
  const {
    editor,
    bridge,
    clockReader,
    selectedClipId,
    onSelectClip,
    zoomPxPerSec,
    theme,
    controller,
  } = props;
  const model = editor.project.timeline;
  const bookmarks = editor.project.bookmarks ?? [];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const [menuClip, setMenuClip] = useState<TimelineContextClip | null>(null);
  const { playing, setPlaying } = useBridgePlaying(bridge);
  const { scrollLeftPx, handleZoomChange, handlePointerZoom, handleScrollChange } =
    useTimelineViewport({
      canvasRef,
      clockReader,
      zoomPxPerSec,
      onZoomChange: props.onZoomChange,
    });
  const options = useTimelineRenderOptions({
    binItems: editor.project.binItems,
    zoomPxPerSec,
    scrollLeftPx,
    selectedClipId,
    snapEnabled: props.snapEnabled,
    bookmarks,
  });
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
      onZoomAtPointer: handlePointerZoom,
      onScrollChange: handleScrollChange,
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

  const { togglePlay, stepBy } = createTransportHandlers({
    bridge,
    clockReader,
    durationFlicks: model.durationFlicks,
    setPlaying,
    onAnnounce: props.onAnnounce,
  });
  const { handleKeyDown, handleContextMenu } = createCanvasInputHandlers({
    canvasRef,
    model,
    selectedClipId,
    zoomPxPerSec,
    controller,
    onSelectClip,
    onCancelDrag: cancelDrag,
    onMenuClipChange: setMenuClip,
  });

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
      <StudioTimelineResizer size={props.timelineSize} onChange={props.onTimelineSizeChange} />
      <SiteStudioTimelineToolbar
        model={model}
        selectedClipId={selectedClipId}
        canUndo={editor.canUndo}
        canRedo={editor.canRedo}
        snapEnabled={props.snapEnabled}
        canExtractAudio={canExtractAudioFromClip(model, selectedClipId)}
        zoomPxPerSec={zoomPxPerSec}
        timecodeRef={timecodeRef}
        playing={playing}
        onTogglePlay={togglePlay}
        onStep={stepBy}
        onZoomChange={handleZoomChange}
        actions={props.actions}
      />
      {menuClip ? (
        <StudioTimelineContextMenu
          clipLabel={menuClip.label}
          canExtractAudio={canExtractAudioFromClip(model, menuClip.id)}
          actions={props.actions}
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
        onMoveTrack={controller.moveTrack}
        onReorderTracks={controller.reorderTrack}
        onKeyDown={handleKeyDown}
        onContextMenu={handleContextMenu}
      />
    </section>
  );
}
