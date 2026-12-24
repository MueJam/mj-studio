import {
  BackIcon,
  ForwardIcon,
  PauseIcon,
  PlayIcon,
} from "../site/components/interactive/demo-icons";

export interface StudioStageTransportProps {
  readonly playing: boolean;
  readonly shortcutsOn: boolean;
  readonly onTogglePlay: () => void;
  readonly onStep: (deltaSec: number) => void;
}

export function StudioStageTransport({
  playing,
  shortcutsOn,
  onTogglePlay,
  onStep,
}: StudioStageTransportProps) {
  return (
    <div className="studio__transport">
      <div className="studio__transport-row">
        <div className="studio__time">
          <span className="studio__transport-side" aria-hidden="true" />
        </div>
        <div className="studio__btns">
          <button
            type="button"
            className="studio__icon-btn"
            aria-label="Step back 1 second"
            onClick={() => onStep(-1)}
          >
            <BackIcon size={18} />
          </button>
          <button
            type="button"
            className="studio__play-btn"
            data-testid="transport-play"
            aria-pressed={playing}
            aria-label={playing ? "Pause playback" : "Start playback"}
            onClick={onTogglePlay}
          >
            {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
            <span>{playing ? "Pause playback" : "Start playback"}</span>
          </button>
          <button
            type="button"
            className="studio__icon-btn"
            aria-label="Step forward 1 second"
            onClick={() => onStep(1)}
          >
            <ForwardIcon size={18} />
          </button>
        </div>
        <div className="studio__transport-side" />
      </div>
      <p className="studio__keys-hint">
        {shortcutsOn ? "Space play/pause · J back · K pause · L forward" : "Shortcuts are off"}
      </p>
    </div>
  );
}
