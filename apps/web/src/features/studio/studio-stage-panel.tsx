import { useRef, useState } from "react";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  TimelineViewModel,
} from "../timeline/types";
import {
  type IStudioPlaybackBridge,
  STUDIO_ASPECT_IDS,
  type StudioAspectId,
  type StudioMediaBinItem,
} from "../viewport/types";
import { StudioStageTransport } from "./studio-stage-transport";
import { useBridgePlaying } from "./use-bridge-playing";
import { useStageEngines } from "./use-stage-engines";

export interface SiteStudioStagePanelProps {
  readonly aspectId: StudioAspectId;
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly selectedTrack: TimelineTrackView | null;
  readonly selectedItem: TimelineItemView | null;
  readonly durationFlicks: number;
  readonly shortcutsOn: boolean;
  readonly onAspectChange: (aspect: StudioAspectId) => void;
  readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
  readonly onAnnounce: (message: string) => void;
}

const STEP_FLICKS = 705_600_000;

export function SiteStudioStagePanel(p: SiteStudioStagePanelProps) {
  const { playing, setPlaying } = useBridgePlaying(p.bridge);
  const [isFull, setIsFull] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gizmoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const driftRef = useRef<HTMLSpanElement | null>(null);

  useStageEngines({
    videoCanvasRef,
    gizmoCanvasRef,
    driftRef,
    ...p,
  });

  const togglePlay = (): void => {
    p.bridge.togglePlay();
    const next = p.bridge.isPlaying();
    setPlaying(next);
    p.onAnnounce(next ? "Playing" : "Paused");
  };
  const stepBy = (delta: number): void => {
    const target = p.bridge.clockReader.getPlayheadFlicks() + delta * STEP_FLICKS;
    p.bridge.seekToFlicks(Math.min(Math.max(0, target), p.durationFlicks));
    p.onAnnounce(delta < 0 ? "Stepped back 1 second" : "Stepped forward 1 second");
  };
  const toggleFull = async (): Promise<void> => {
    const el = stageRef.current;
    if (el === null || typeof el.requestFullscreen !== "function") return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
        setIsFull(false);
      } else {
        await el.requestFullscreen();
        setIsFull(true);
      }
    } catch {
      p.onAnnounce("Fullscreen is unavailable in this window.");
    }
  };

  return (
    <>
      <div className="studio__monitor" ref={stageRef}>
        <div className="studio__monitor-bar">
          <span className="studio__monitor-label">
            <span className="studio__monitor-dot" />
            Program
          </span>
          {/* biome-ignore lint/a11y/useSemanticElements: compact aspect toggle group */}
          <div className="studio-aspects" role="group" aria-label="Frame shape">
            {STUDIO_ASPECT_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className="studio-aspect-btn"
                data-testid={`aspect-${id}`}
                aria-pressed={p.aspectId === id}
                onClick={() => p.onAspectChange(id)}
              >
                {id}
              </button>
            ))}
          </div>
          <span ref={driftRef} className="studio__monitor-meta" data-testid="stage-sync-readout">
            00:00:00:00 · Δ0.0ms
          </span>
          <button
            type="button"
            className="studio-aspect-btn"
            data-testid="stage-fullscreen"
            aria-pressed={isFull}
            onClick={() => void toggleFull()}
          >
            {isFull ? "Exit Full" : "Full"}
          </button>
        </div>
        <figure className="studio__stage" aria-label="Video preview">
          <div className="studio__stage-shell">
            <div className="studio__ratio" data-testid="viewport-frame" data-aspect={p.aspectId}>
              <canvas
                ref={videoCanvasRef}
                className="studio__viewport-canvas"
                data-testid="viewport-canvas"
                width={1280}
                height={720}
                aria-label="Video preview canvas"
              />
              <canvas
                ref={gizmoCanvasRef}
                className="studio__gizmo-canvas"
                data-testid="viewport-gizmo-canvas"
                width={1280}
                height={720}
                aria-label="Transform overlay canvas"
              />
            </div>
          </div>
          <figcaption className="visually-hidden">Video preview stage</figcaption>
        </figure>
      </div>
      <StudioStageTransport
        playing={playing}
        shortcutsOn={p.shortcutsOn}
        onTogglePlay={togglePlay}
        onStep={stepBy}
      />
    </>
  );
}
