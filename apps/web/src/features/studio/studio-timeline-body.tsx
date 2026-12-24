import type { KeyboardEvent, MouseEvent, RefObject } from "react";
import type { TimelineBookmark, TimelineViewModel } from "../timeline/types";
import { SiteStudioTimelineBookmarks } from "./studio-timeline-bookmarks";
import { SiteStudioTimelineHeaders } from "./studio-timeline-headers";
import { SiteStudioTimelineMirror } from "./studio-timeline-mirror";
import type { TimelineController } from "./timeline-controller";

export interface SiteStudioTimelineBodyProps {
  readonly model: TimelineViewModel;
  readonly bookmarks: readonly TimelineBookmark[];
  readonly selectedClipId: string | null;
  readonly zoomPxPerSec: number;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly controller: TimelineController;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onMoveTrack: (trackId: string, direction: "up" | "down") => void;
  readonly onReorderTracks: (trackId: string, targetTrackId: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLCanvasElement>) => void;
  readonly onContextMenu: (event: MouseEvent<HTMLCanvasElement>) => void;
}

export function SiteStudioTimelineBody({
  model,
  bookmarks,
  selectedClipId,
  zoomPxPerSec,
  canvasRef,
  controller,
  onSeekFlicks,
  onSelectClip,
  onMoveTrack,
  onReorderTracks,
  onKeyDown,
  onContextMenu,
}: SiteStudioTimelineBodyProps) {
  return (
    <>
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
          onMoveTrack={onMoveTrack}
          onReorderTracks={onReorderTracks}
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
            onKeyDown={onKeyDown}
            onContextMenu={onContextMenu}
          />
        </div>
      </div>
      <SiteStudioTimelineMirror
        model={model}
        bookmarks={bookmarks}
        selectedClipId={selectedClipId}
        onSelectClip={onSelectClip}
      />
    </>
  );
}
