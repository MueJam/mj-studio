import type { DragEvent } from "react";
import { trackHeaderClass } from "../timeline/timeline-geometry";
import type { TimelineTrackView } from "../timeline/types";
import { GripVertical } from "./studio-icons";
import { TrackHeaderControls } from "./studio-timeline-header-controls";

export interface HeaderProps {
  readonly track: TimelineTrackView;
  readonly displayName: string;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly isDragging: boolean;
  readonly isDropTarget: boolean;
  readonly onToggleMute: (trackId: string) => void;
  readonly onToggleLock: (trackId: string) => void;
  readonly onToggleHidden: (trackId: string) => void;
  readonly onMoveTrack: (trackId: string, direction: "up" | "down") => void;
  readonly onDragStart: (event: DragEvent<HTMLElement>, trackId: string) => void;
  readonly onDragOverRow: (event: DragEvent<HTMLElement>, trackId: string) => void;
  readonly onDropRow: (event: DragEvent<HTMLElement>, trackId: string) => void;
  readonly onDragEnd: () => void;
  readonly onRemoveTrack: (trackId: string) => void;
}

export function TrackHeaderRow(p: HeaderProps) {
  const { track, displayName } = p;
  const muted = track.muted === true;
  const locked = track.locked === true;
  const hidden = track.hidden === true;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: mouse drag/drop layer-reorder dropzone
    <div
      className={trackHeaderClass(track.kind)}
      data-track-kind={track.kind}
      data-track-id={track.trackId}
      data-testid={`track-header-${track.trackId}`}
      data-muted={muted ? "true" : "false"}
      data-locked={locked ? "true" : "false"}
      data-hidden={hidden ? "true" : "false"}
      data-dragging={p.isDragging ? "true" : "false"}
      data-drop-target={p.isDropTarget ? "true" : "false"}
      onDragOver={(event) => p.onDragOverRow(event, track.trackId)}
      onDrop={(event) => p.onDropRow(event, track.trackId)}
    >
      <span
        className="studio-tl-header__grip"
        draggable
        aria-hidden="true"
        title="Drag to reorder layer"
        data-testid={`track-drag-${track.trackId}`}
        onDragStart={(event) => p.onDragStart(event, track.trackId)}
        onDragEnd={p.onDragEnd}
      >
        <GripVertical />
      </span>
      <span className="studio-tl-header__name" title={displayName}>
        {displayName}
      </span>
      <TrackHeaderControls
        track={track}
        displayName={displayName}
        muted={muted}
        locked={locked}
        hidden={hidden}
        isFirst={p.isFirst}
        isLast={p.isLast}
        onToggleMute={p.onToggleMute}
        onToggleLock={p.onToggleLock}
        onToggleHidden={p.onToggleHidden}
        onMoveTrack={p.onMoveTrack}
        onRemoveTrack={p.onRemoveTrack}
      />
    </div>
  );
}
