"use client";

import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import type { TimelineTrackView } from "../../../studio-runtime/timeline/types";
import type { MobileStudioCopy } from "./mobile-copy";

const BTN =
  "mj-focus-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xs border border-border-subtle bg-paper text-ink hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-40";

export interface MobileTrackRowProps {
  readonly track: TimelineTrackView;
  readonly index: number;
  readonly totalTracks: number;
  readonly copy: MobileStudioCopy;
  readonly isDragging: boolean;
  readonly controller: TimelineController;
  readonly onGripDown: (e: ReactPointerEvent<HTMLButtonElement>, trackId: string) => void;
  readonly onGripUp: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  readonly onGripCancel: (e: ReactPointerEvent<HTMLButtonElement>) => void;
}

function trackName(track: TimelineTrackView, index: number, copy: MobileStudioCopy): string {
  if (track.kind === "audio") return `${copy.audioTrack} ${index + 1}`;
  if (track.kind === "caption") return `${copy.captionsTrack} ${index + 1}`;
  return `${copy.videoTrack} ${index + 1}`;
}

export function MobileTrackRow(p: MobileTrackRowProps) {
  const { track, index, totalTracks, copy, controller } = p;
  const label = trackName(track, index, copy);
  const muted = track.muted === true;
  const hidden = track.hidden === true;
  const locked = track.locked === true;
  const isMain = track.kind === "main";
  const muteLabel = muted ? copy.unmuteTrack : copy.muteTrack;

  return (
    <li
      data-track-id={track.trackId}
      data-dragging={p.isDragging ? "true" : "false"}
      className="flex flex-wrap items-center justify-between gap-2 rounded-xs border border-border-subtle bg-paper-raised p-2"
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          disabled={isMain}
          aria-label={`${copy.dragTrack}: ${label}`}
          onPointerDown={(e) => p.onGripDown(e, track.trackId)}
          onPointerUp={p.onGripUp}
          onPointerCancel={p.onGripCancel}
          className={`${BTN} touch-none`}
        >
          <GripVertical aria-hidden="true" className="size-4" />
        </button>
        <span className="truncate text-small font-semibold text-ink">{label}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          className={BTN}
          disabled={isMain || index === 0}
          aria-label={`${copy.moveUp}: ${label}`}
          onClick={() => controller.moveTrack(track.trackId, "up")}
        >
          <ArrowUp aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className={BTN}
          disabled={isMain || index === totalTracks - 1}
          aria-label={`${copy.moveDown}: ${label}`}
          onClick={() => controller.moveTrack(track.trackId, "down")}
        >
          <ArrowDown aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className={BTN}
          aria-pressed={muted}
          aria-label={`${muteLabel}: ${label}`}
          onClick={() => controller.toggleMute(track.trackId)}
        >
          {muted ? (
            <VolumeX aria-hidden="true" className="size-4" />
          ) : (
            <Volume2 aria-hidden="true" className="size-4" />
          )}
        </button>
        <button
          type="button"
          className={BTN}
          aria-pressed={hidden}
          aria-label={`${copy.hideTrack}: ${label}`}
          onClick={() => controller.toggleHidden(track.trackId)}
        >
          {hidden ? (
            <EyeOff aria-hidden="true" className="size-4" />
          ) : (
            <Eye aria-hidden="true" className="size-4" />
          )}
        </button>
        <button
          type="button"
          className={BTN}
          aria-pressed={locked}
          aria-label={`${copy.lockTrack}: ${label}`}
          onClick={() => controller.toggleLock(track.trackId)}
        >
          {locked ? (
            <Lock aria-hidden="true" className="size-4" />
          ) : (
            <Unlock aria-hidden="true" className="size-4" />
          )}
        </button>
        {isMain ? null : (
          <button
            type="button"
            className={BTN}
            aria-label={`${copy.removeTrack}: ${label}`}
            onClick={() => controller.removeTrack(track.trackId)}
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>
    </li>
  );
}
