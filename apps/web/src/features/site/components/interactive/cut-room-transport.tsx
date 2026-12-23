import { DEMO_COPY } from "../../data/demo";
import type { DemoState } from "../../lib/demo-machine";
import { BackIcon, ForwardIcon, PauseIcon, PlayIcon } from "./demo-icons";

interface Props {
  readonly state: DemoState;
  readonly duration: number;
  readonly timeText: string;
  readonly onTogglePlay: () => void;
  readonly onSeekBy: (deltaSec: number) => void;
  readonly onSeek: (seconds: number) => void;
}

export default function CutRoomTransport({
  state,
  duration,
  timeText,
  onTogglePlay,
  onSeekBy,
  onSeek,
}: Props) {
  const copy = DEMO_COPY;
  return (
    <div className="cutroom__transport">
      <div className="cutroom__transport-row">
        <div className="cutroom__time" aria-hidden="true">
          {timeText}
        </div>
        <div className="cutroom__btns">
          <button
            type="button"
            className="cutroom__icon-btn"
            aria-label={copy.transport.back}
            title={copy.transport.back}
            onClick={() => onSeekBy(-1)}
          >
            <BackIcon />
          </button>
          <button type="button" className="cutroom__play-btn" onClick={onTogglePlay}>
            {state.isPlaying ? <PauseIcon key="pause" /> : <PlayIcon key="play" />}
            <span>{state.isPlaying ? copy.transport.pause : copy.transport.play}</span>
          </button>
          <button
            type="button"
            className="cutroom__icon-btn"
            aria-label={copy.transport.forward}
            title={copy.transport.forward}
            onClick={() => onSeekBy(1)}
          >
            <ForwardIcon />
          </button>
        </div>
        <span className="cutroom__transport-side" aria-hidden="true" />
      </div>

      <div className="cutroom__range-wrap">
        <progress
          className="cutroom__range-progress"
          value={Math.min(state.playheadSec, duration)}
          max={duration}
          aria-hidden="true"
        />
        <input
          className="cutroom__range"
          type="range"
          min={0}
          max={duration}
          step={0.1}
          value={Math.min(state.playheadSec, duration)}
          onChange={(event) => onSeek(Number(event.target.value))}
          aria-label={copy.transport.seek}
          aria-valuetext={timeText}
        />
      </div>
    </div>
  );
}
