import { trackHeaderClass } from "../timeline/timeline-geometry";
import type { TimelineTrackView } from "../timeline/types";

export interface SiteStudioTimelineHeadersProps {
  readonly tracks: readonly TimelineTrackView[];
  readonly onToggleMute: (trackId: string) => void;
  readonly onToggleLock: (trackId: string) => void;
  readonly onToggleHidden: (trackId: string) => void;
  readonly onRemoveTrack: (trackId: string) => void;
}

interface HeaderProps {
  readonly track: TimelineTrackView;
  readonly onToggleMute: (trackId: string) => void;
  readonly onToggleLock: (trackId: string) => void;
  readonly onToggleHidden: (trackId: string) => void;
  readonly onRemoveTrack: (trackId: string) => void;
}

function TrackHeaderButton(props: {
  readonly label: string;
  readonly pressed?: boolean;
  readonly testId: string;
  readonly onClick: () => void;
  readonly children: string;
}) {
  return (
    <button
      type="button"
      className="studio-tl-header__btn"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      data-testid={props.testId}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

function TrackHeader({
  track,
  onToggleMute,
  onToggleLock,
  onToggleHidden,
  onRemoveTrack,
}: HeaderProps) {
  return (
    <div
      className={trackHeaderClass(track.kind)}
      data-track-kind={track.kind}
      data-track-id={track.trackId}
      data-testid={`track-header-${track.trackId}`}
      data-muted={track.muted === true ? "true" : "false"}
      data-locked={track.locked === true ? "true" : "false"}
      data-hidden={track.hidden === true ? "true" : "false"}
    >
      <span className="studio-tl-header__name" title={track.label}>
        {track.label}
      </span>
      <div className="studio-tl-header__controls">
        <TrackHeaderButton
          label={`Mute ${track.label}`}
          pressed={track.muted === true}
          testId={`track-mute-${track.trackId}`}
          onClick={() => onToggleMute(track.trackId)}
        >
          M
        </TrackHeaderButton>
        <TrackHeaderButton
          label={`Lock ${track.label}`}
          pressed={track.locked === true}
          testId={`track-lock-${track.trackId}`}
          onClick={() => onToggleLock(track.trackId)}
        >
          L
        </TrackHeaderButton>
        <TrackHeaderButton
          label={`Hide ${track.label}`}
          pressed={track.hidden === true}
          testId={`track-hide-${track.trackId}`}
          onClick={() => onToggleHidden(track.trackId)}
        >
          H
        </TrackHeaderButton>
        <button
          type="button"
          className="studio-tl-header__btn"
          aria-label={`Remove ${track.label}`}
          title={track.kind === "main" ? "Main track cannot be removed" : `Remove ${track.label}`}
          data-testid={`track-remove-${track.trackId}`}
          disabled={track.kind === "main"}
          onClick={() => onRemoveTrack(track.trackId)}
        >
          ×
        </button>
      </div>
    </div>
  );
}

/** CSP-safe DOM track headers (no inline height/top; static classes match timeline-geometry.ts). */
export function SiteStudioTimelineHeaders({
  tracks,
  onToggleMute,
  onToggleLock,
  onToggleHidden,
  onRemoveTrack,
}: SiteStudioTimelineHeadersProps) {
  return (
    <div className="studio__tl-headers" data-testid="timeline-track-headers">
      <div className="studio-tl-ruler-spacer" aria-hidden="true" />
      {tracks.map((track) => (
        <TrackHeader
          key={track.trackId}
          track={track}
          onToggleMute={onToggleMute}
          onToggleLock={onToggleLock}
          onToggleHidden={onToggleHidden}
          onRemoveTrack={onRemoveTrack}
        />
      ))}
    </div>
  );
}
