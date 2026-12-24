import { type DragEvent, type RefObject, useState } from "react";
import { MEDIA_DRAG_MIME } from "../media-bin/media-kinds";
import { canvasXToFlicks } from "../timeline/time-format";
import { trackAtY } from "../timeline/timeline-geometry";
import type { TimelineViewModel } from "../timeline/types";

function isMediaDrag(event: DragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer.types).includes(MEDIA_DRAG_MIME);
}

export interface TimelineMediaDropParams {
  readonly model: TimelineViewModel;
  readonly zoomPxPerSec: number;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly onDropMedia: (itemId: string, startFlicks: number, targetTrackId?: string) => void;
}

export function useTimelineMediaDrop(params: TimelineMediaDropParams) {
  const [dropActive, setDropActive] = useState(false);
  const { model, zoomPxPerSec, canvasRef, onDropMedia } = params;
  const onDragOver = (event: DragEvent<HTMLElement>): void => {
    if (!isMediaDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDropActive(true);
  };
  const onDragLeave = (event: DragEvent<HTMLElement>): void => {
    const related = event.relatedTarget as Node | null;
    if (related !== null && event.currentTarget.contains(related)) return;
    setDropActive(false);
  };
  const onDrop = (event: DragEvent<HTMLElement>): void => {
    if (!isMediaDrag(event)) return;
    event.preventDefault();
    setDropActive(false);
    const itemId = event.dataTransfer.getData(MEDIA_DRAG_MIME);
    const canvas = canvasRef.current;
    if (itemId.length === 0 || canvas === null) return;
    const rect = canvas.getBoundingClientRect();
    const startFlicks = canvasXToFlicks(
      event.clientX - rect.left,
      zoomPxPerSec,
      0,
      model.durationFlicks,
    );
    const hitTrack = trackAtY(model.tracks, event.clientY - rect.top);
    onDropMedia(itemId, startFlicks, hitTrack?.track.trackId);
  };
  return { dropActive, onDragOver, onDragLeave, onDrop };
}
