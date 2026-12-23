import {
  BackIcon,
  ForwardIcon,
  PauseIcon,
  PlayIcon,
} from "../site/components/interactive/demo-icons";
import {
  type IStudioPlaybackBridge,
  STUDIO_ASPECT_IDS,
  type StudioAspectId,
} from "../viewport/types";
import { useBridgePlaying } from "./use-bridge-playing";

export interface SiteStudioStagePanelProps {
  readonly aspectId: StudioAspectId;
  readonly bridge: IStudioPlaybackBridge;
  readonly durationFlicks: number;
  readonly shortcutsOn: boolean;
  readonly onAspectChange: (aspect: StudioAspectId) => void;
  readonly onAnnounce: (message: string) => void;
}

const STEP_FLICKS = 705_600_000;
const STAGE_POSTER = "/assets/video/bloom-poster.webp";

export function SiteStudioStagePanel({
  aspectId,
  bridge,
  durationFlicks,
  shortcutsOn,
  onAspectChange,
  onAnnounce,
}: SiteStudioStagePanelProps) {
  const { playing, setPlaying } = useBridgePlaying(bridge);
  const togglePlay = (): void => {
    bridge.togglePlay();
    const next = bridge.isPlaying();
    setPlaying(next);
    onAnnounce(next ? "Playing" : "Paused");
  };
  const stepBy = (delta: number): void => {
    const next = bridge.clockReader.getPlayheadFlicks() + delta * STEP_FLICKS;
    bridge.seekToFlicks(Math.min(Math.max(0, next), durationFlicks));
    onAnnounce(delta < 0 ? "Stepped back 1 second" : "Stepped forward 1 second");
  };

  return (
    <>
      <div className="studio__monitor">
        <div className="studio__monitor-bar">
          <span className="studio__monitor-label">
            <span className="studio__monitor-dot" />
            Program
          </span>
          {/* biome-ignore lint/a11y/useSemanticElements: compact aspect toggle group, not a form field */}
          <div className="studio-aspects" role="group" aria-label="Frame shape">
            {STUDIO_ASPECT_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className="studio-aspect-btn"
                data-testid={`aspect-${id}`}
                aria-pressed={aspectId === id}
                onClick={() => onAspectChange(id)}
              >
                {id}
              </button>
            ))}
          </div>
          <span className="studio__monitor-meta">{aspectId} · 1080p</span>
        </div>

        <figure className="studio__stage" aria-label="Video preview">
          <div className="studio__stage-shell">
            <div className="studio__ratio" data-testid="viewport-frame" data-aspect={aspectId}>
              <img
                className="studio__poster"
                src={STAGE_POSTER}
                alt=""
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
              <canvas
                className="studio__viewport-canvas"
                data-testid="viewport-canvas"
                width={1280}
                height={720}
                aria-label="Video preview canvas"
              />
            </div>
          </div>
          <figcaption className="visually-hidden">Video preview stage</figcaption>
        </figure>
      </div>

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
              onClick={() => stepBy(-1)}
            >
              <BackIcon size={18} />
            </button>
            <button
              type="button"
              className="studio__play-btn"
              data-testid="transport-play"
              aria-pressed={playing}
              aria-label={playing ? "Pause playback" : "Start playback"}
              onClick={togglePlay}
            >
              {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
              <span>{playing ? "Pause playback" : "Start playback"}</span>
            </button>
            <button
              type="button"
              className="studio__icon-btn"
              aria-label="Step forward 1 second"
              onClick={() => stepBy(1)}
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
    </>
  );
}
