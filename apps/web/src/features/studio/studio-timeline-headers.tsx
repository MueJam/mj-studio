import { type DragEvent, useState } from "react";
import type { TimelineTrackView } from "../timeline/types";
import { useStudioCopy } from "./studio-copy";
import { computeTrackDisplayNames } from "./studio-timeline-header-names";
import { TrackHeaderRow } from "./studio-timeline-header-row";

const TRACK_DRAG_MIME = "application/x-muejam-track";

export interface SiteStudioTimelineHeadersProps {
  readonly tracks: readonly TimelineTrackView[];
  readonly onToggleMute: (trackId: string) => void;
  readonly onToggleLock: (trackId: string) => void;
  readonly onToggleHidden: (trackId: string) => void;
  readonly onMoveTrack: (trackId: string, direction: "up" | "down") => void;
  readonly onReorderTracks: (trackId: string, targetTrackId: string) => void;
  readonly onRemoveTrack: (trackId: string) => void;
}

export function SiteStudioTimelineHeaders(p: SiteStudioTimelineHeadersProps) {
  const copy = useStudioCopy();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const displayNames = computeTrackDisplayNames(p.tracks, {
    video: copy.videoTrack,
    audio: copy.audioTrack,
    captions: copy.captionsTrack,
  });

  const resetDrag = (): void => {
    setDraggingId(null);
    setDropTargetId(null);
  };
  const handleDragStart = (event: DragEvent<HTMLElement>, trackId: string): void => {
    setDraggingId(trackId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(TRACK_DRAG_MIME, trackId);
    event.dataTransfer.setData("text/plain", trackId);
  };
  const handleDragOverRow = (event: DragEvent<HTMLElement>, targetId: string): void => {
    if (draggingId === null || draggingId === targetId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropTargetId !== targetId) setDropTargetId(targetId);
  };
  const handleDropRow = (event: DragEvent<HTMLElement>, targetId: string): void => {
    const dragged = draggingId ?? event.dataTransfer.getData(TRACK_DRAG_MIME);
    if (dragged.length === 0) return;
    event.preventDefault();
    resetDrag();
    if (dragged !== targetId) p.onReorderTracks(dragged, targetId);
  };

  return (
    <div className="studio__tl-headers" data-testid="timeline-track-headers">
      <div className="studio-tl-ruler-spacer" aria-hidden="true" />
      {p.tracks.map((track, index) => (
        <TrackHeaderRow
          key={track.trackId}
          track={track}
          displayName={displayNames.get(track.trackId) ?? track.label}
          isFirst={index === 0}
          isLast={index === p.tracks.length - 1}
          isDragging={draggingId === track.trackId}
          isDropTarget={dropTargetId === track.trackId}
          onToggleMute={p.onToggleMute}
          onToggleLock={p.onToggleLock}
          onToggleHidden={p.onToggleHidden}
          onMoveTrack={p.onMoveTrack}
          onDragStart={handleDragStart}
          onDragOverRow={handleDragOverRow}
          onDropRow={handleDropRow}
          onDragEnd={resetDrag}
          onRemoveTrack={p.onRemoveTrack}
        />
      ))}
    </div>
  );
}
