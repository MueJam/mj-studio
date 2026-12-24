import { Pause, Play, SkipBack, SkipForward } from "./studio-icons";

export interface StudioStageTransportProps {
  readonly playing: boolean;
  readonly onTogglePlay: () => void;
  readonly onStep: (deltaSec: number) => void;
}

/** Primary playback transport, docked in the center of the timeline toolbar. */
export function StudioStageTransport({ playing, onTogglePlay, onStep }: StudioStageTransportProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: compact transport icon group, not a form fieldset
    <div className="studio-transport" role="group" aria-label="Playback controls">
      <button
        type="button"
        className="studio-transport__btn"
        aria-label="Step back 1 second"
        title="Back 1s (J)"
        onClick={() => onStep(-1)}
      >
        <SkipBack />
      </button>
      <button
        type="button"
        className="studio-transport__play"
        data-testid="transport-play"
        aria-pressed={playing}
        aria-label={playing ? "Pause playback" : "Start playback"}
        title={playing ? "Pause (Space)" : "Play (Space)"}
        onClick={onTogglePlay}
      >
        {playing ? <Pause /> : <Play />}
      </button>
      <button
        type="button"
        className="studio-transport__btn"
        aria-label="Step forward 1 second"
        title="Forward 1s (L)"
        onClick={() => onStep(1)}
      >
        <SkipForward />
      </button>
    </div>
  );
}
