"use client";

import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { Sheet } from "../../../components/ui/dialog";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import type { TimelineTrackView } from "../../../studio-runtime/timeline/types";
import type { MobileStudioCopy } from "./mobile-copy";
import { MobileTrackRow } from "./mobile-track-row";
import { tryCapturePointer, tryReleasePointer } from "./use-mobile-timeline-canvas";

export interface MobileTracksSheetProps {
  readonly open: boolean;
  readonly copy: MobileStudioCopy;
  readonly tracks: readonly TimelineTrackView[];
  readonly controller: TimelineController;
  readonly onClose: () => void;
}

export function MobileTracksSheet(p: MobileTracksSheetProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);

  const onGripDown = (e: ReactPointerEvent<HTMLButtonElement>, trackId: string) => {
    tryCapturePointer(e.currentTarget, e.pointerId);
    draggingIdRef.current = trackId;
    setDraggingId(trackId);
  };

  const onGripUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    tryReleasePointer(e.currentTarget, e.pointerId);
    const sourceId = draggingIdRef.current;
    draggingIdRef.current = null;
    setDraggingId(null);
    if (sourceId === null) return;
    const hit = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>("[data-track-id]");
    const targetId = hit?.dataset.trackId;
    if (targetId !== undefined && targetId !== sourceId) {
      p.controller.reorderTrack(sourceId, targetId);
    }
  };

  const onGripCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    tryReleasePointer(e.currentTarget, e.pointerId);
    draggingIdRef.current = null;
    setDraggingId(null);
  };

  return (
    <Sheet
      side="bottom"
      open={p.open}
      onOpenChange={(next) => {
        if (!next) p.onClose();
      }}
      title={p.copy.tracks}
      closeLabel={p.copy.close}
    >
      <ul className="flex flex-col gap-2" data-testid="mobile-tracks-sheet">
        {p.tracks.map((track, idx) => (
          <MobileTrackRow
            key={track.trackId}
            track={track}
            index={idx}
            totalTracks={p.tracks.length}
            copy={p.copy}
            isDragging={draggingId === track.trackId}
            controller={p.controller}
            onGripDown={onGripDown}
            onGripUp={onGripUp}
            onGripCancel={onGripCancel}
          />
        ))}
      </ul>
    </Sheet>
  );
}
