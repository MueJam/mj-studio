"use client";

import { Eye, EyeOff, Lock, Trash2, Unlock, Volume2, VolumeX } from "lucide-react";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import type { TimelineTrackView } from "../../../studio-runtime/timeline/types";
import styles from "../../../styles/studio/studio-timeline.module.css";
import { useStudioCopy } from "../chrome/copy";

export interface StudioTimelineHeadersProps {
  readonly tracks: readonly TimelineTrackView[];
  readonly controller: TimelineController;
}

function localizedTrackName(
  track: TimelineTrackView,
  index: number,
  copy: ReturnType<typeof useStudioCopy>,
): string {
  if (track.kind === "audio") return `${copy.timeline.audioTrack} ${index + 1}`;
  if (track.kind === "caption") return `${copy.timeline.captionsTrack} ${index + 1}`;
  return `${copy.timeline.videoTrack} ${index + 1}`;
}

export function StudioTimelineHeaders({ tracks, controller }: StudioTimelineHeadersProps) {
  const copy = useStudioCopy();
  return (
    <div className={styles.headers} data-testid="timeline-track-headers">
      {tracks.map((track, index) => {
        const label = localizedTrackName(track, index, copy);
        const muted = track.muted === true;
        const hidden = track.hidden === true;
        const locked = track.locked === true;
        return (
          <div key={track.trackId} className={styles.headerRow}>
            <span className={styles.trackName} title={label}>
              {label}
            </span>
            <div className={styles.trackControls}>
              <button
                type="button"
                className={styles.trackIconBtn}
                aria-label={`${copy.timeline.muteTrack}: ${label}`}
                aria-pressed={muted}
                onClick={() => controller.toggleMute(track.trackId)}
              >
                {muted ? (
                  <VolumeX aria-hidden="true" className="size-3.5" />
                ) : (
                  <Volume2 aria-hidden="true" className="size-3.5" />
                )}
              </button>
              <button
                type="button"
                className={styles.trackIconBtn}
                aria-label={`${copy.timeline.hideTrack}: ${label}`}
                aria-pressed={hidden}
                onClick={() => controller.toggleHidden(track.trackId)}
              >
                {hidden ? (
                  <EyeOff aria-hidden="true" className="size-3.5" />
                ) : (
                  <Eye aria-hidden="true" className="size-3.5" />
                )}
              </button>
              <button
                type="button"
                className={styles.trackIconBtn}
                aria-label={`${copy.timeline.lockTrack}: ${label}`}
                aria-pressed={locked}
                onClick={() => controller.toggleLock(track.trackId)}
              >
                {locked ? (
                  <Lock aria-hidden="true" className="size-3.5" />
                ) : (
                  <Unlock aria-hidden="true" className="size-3.5" />
                )}
              </button>
              {track.kind !== "main" ? (
                <button
                  type="button"
                  className={styles.trackIconBtn}
                  aria-label={`${copy.timeline.removeTrack}: ${label}`}
                  onClick={() => controller.removeTrack(track.trackId)}
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
