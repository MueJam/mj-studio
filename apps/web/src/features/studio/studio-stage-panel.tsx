import { useEffect, useRef, useState } from "react";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  TimelineViewModel,
} from "../timeline/types";
import type { IStudioPlaybackBridge, StudioAspectId, StudioMediaBinItem } from "../viewport/types";
import { Maximize2, Minimize2 } from "./studio-icons";
import { useStageEngines } from "./use-stage-engines";

export interface SiteStudioStagePanelProps {
  readonly aspectId: StudioAspectId;
  readonly stageWidthPx: number;
  readonly stageHeightPx: number;
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly selectedTrack: TimelineTrackView | null;
  readonly selectedItem: TimelineItemView | null;
  readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
  readonly onAnnounce: (message: string) => void;
}

export function SiteStudioStagePanel(p: SiteStudioStagePanelProps) {
  const [isFull, setIsFull] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gizmoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const driftRef = useRef<HTMLSpanElement | null>(null);

  useStageEngines({
    videoCanvasRef,
    gizmoCanvasRef,
    driftRef,
    bridge: p.bridge,
    model: p.model,
    binItems: p.binItems,
    selectedTrack: p.selectedTrack,
    selectedItem: p.selectedItem,
    stageWidthPx: p.stageWidthPx,
    stageHeightPx: p.stageHeightPx,
    onCommitTransform: p.onCommitTransform,
    onAnnounce: p.onAnnounce,
  });

  useEffect(() => {
    const sync = (): void => setIsFull(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  const toggleFull = async (): Promise<void> => {
    const el = stageRef.current;
    if (el === null || typeof el.requestFullscreen !== "function") {
      p.onAnnounce("Fullscreen is unavailable in this window.");
      return;
    }
    try {
      if (document.fullscreenElement === el) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      p.onAnnounce("Fullscreen is unavailable in this window.");
    }
  };

  return (
    <div className="studio__monitor" ref={stageRef}>
      <figure className="studio__stage" aria-label="Video preview">
        <div className="studio__stage-shell">
          <div
            className="studio__ratio"
            data-testid="viewport-frame"
            data-aspect={p.aspectId}
            data-quality-width={p.stageWidthPx}
            data-quality-height={p.stageHeightPx}
          >
            <span className="studio__stage-glow" aria-hidden="true" />
            <canvas
              ref={videoCanvasRef}
              className="studio__viewport-canvas"
              data-testid="viewport-canvas"
              width={p.stageWidthPx}
              height={p.stageHeightPx}
              aria-label="Video preview canvas"
            />
            <canvas
              ref={gizmoCanvasRef}
              className="studio__gizmo-canvas"
              data-testid="viewport-gizmo-canvas"
              width={p.stageWidthPx}
              height={p.stageHeightPx}
              aria-label="Transform overlay canvas"
            />
            <div className="studio__stage-top">
              <span className="studio__monitor-label">
                <span className="studio__monitor-dot" aria-hidden="true" />
                Program
              </span>
              <button
                type="button"
                className="studio__stage-icon-btn"
                data-testid="stage-fullscreen"
                aria-pressed={isFull}
                aria-label={isFull ? "Exit fullscreen preview" : "Fullscreen preview"}
                title={isFull ? "Exit fullscreen" : "Fullscreen"}
                onClick={() => void toggleFull()}
              >
                {isFull ? <Minimize2 /> : <Maximize2 />}
              </button>
            </div>
            <div className="studio__stage-bottom">
              <span
                ref={driftRef}
                className="studio__monitor-meta"
                data-testid="stage-sync-readout"
              >
                00:00:00:00 · Δ0.0ms
              </span>
              <span className="studio__stage-shape">{p.aspectId}</span>
            </div>
          </div>
        </div>
        <figcaption className="visually-hidden">Video preview stage</figcaption>
      </figure>
    </div>
  );
}
