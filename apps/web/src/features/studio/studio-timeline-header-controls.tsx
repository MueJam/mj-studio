import type { ReactNode } from "react";
import type { TimelineTrackView } from "../timeline/types";
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, Volume2, VolumeX, X } from "./studio-icons";

export interface TrackHeaderControlsProps {
  readonly track: TimelineTrackView;
  readonly displayName: string;
  readonly muted: boolean;
  readonly locked: boolean;
  readonly hidden: boolean;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly onToggleMute: (trackId: string) => void;
  readonly onToggleLock: (trackId: string) => void;
  readonly onToggleHidden: (trackId: string) => void;
  readonly onMoveTrack: (trackId: string, direction: "up" | "down") => void;
  readonly onRemoveTrack: (trackId: string) => void;
}

function TrackHeaderButton(props: {
  readonly label: string;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly testId: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="studio-tl-header__btn"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      data-testid={props.testId}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

export function TrackHeaderControls(p: TrackHeaderControlsProps) {
  const { track, displayName } = p;
  return (
    <div className="studio-tl-header__controls">
      <TrackHeaderButton
        label={`Move ${displayName} up`}
        disabled={p.isFirst}
        testId={`track-up-${track.trackId}`}
        onClick={() => p.onMoveTrack(track.trackId, "up")}
      >
        <ChevronUp />
      </TrackHeaderButton>
      <TrackHeaderButton
        label={`Move ${displayName} down`}
        disabled={p.isLast}
        testId={`track-down-${track.trackId}`}
        onClick={() => p.onMoveTrack(track.trackId, "down")}
      >
        <ChevronDown />
      </TrackHeaderButton>
      <TrackHeaderButton
        label={`Mute ${displayName}`}
        pressed={p.muted}
        testId={`track-mute-${track.trackId}`}
        onClick={() => p.onToggleMute(track.trackId)}
      >
        {p.muted ? <VolumeX /> : <Volume2 />}
      </TrackHeaderButton>
      <TrackHeaderButton
        label={`Lock ${displayName}`}
        pressed={p.locked}
        testId={`track-lock-${track.trackId}`}
        onClick={() => p.onToggleLock(track.trackId)}
      >
        <Lock />
      </TrackHeaderButton>
      <TrackHeaderButton
        label={`Hide ${displayName}`}
        pressed={p.hidden}
        testId={`track-hide-${track.trackId}`}
        onClick={() => p.onToggleHidden(track.trackId)}
      >
        {p.hidden ? <EyeOff /> : <Eye />}
      </TrackHeaderButton>
      <button
        type="button"
        className="studio-tl-header__btn studio-tl-header__btn--remove"
        aria-label={`Remove ${displayName}`}
        title={track.kind === "main" ? "Video 1 track cannot be removed" : `Remove ${displayName}`}
        data-testid={`track-remove-${track.trackId}`}
        disabled={track.kind === "main"}
        onClick={() => p.onRemoveTrack(track.trackId)}
      >
        <X />
      </button>
    </div>
  );
}
