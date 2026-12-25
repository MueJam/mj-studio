"use client";

import { Maximize2, Minimize2 } from "lucide-react";
import { useRef } from "react";
import type {
  IStudioPlaybackBridge,
  StudioAspectId,
  StudioMediaBinItem,
} from "../../../studio-runtime/stage/types";
import { useStageEngines } from "../../../studio-runtime/store/use-stage-engines";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  TimelineViewModel,
} from "../../../studio-runtime/timeline/types";
import styles from "../../../styles/studio/studio-stage.module.css";
import { useStudioCopy } from "./copy";
import { useStudioStageControls } from "./use-studio-stage-controls";

export interface StudioStagePanelProps {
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

export function StudioStagePanel(p: StudioStagePanelProps) {
  const copy = useStudioCopy();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gizmoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const driftRef = useRef<HTMLSpanElement | null>(null);
  const { isFull, toggleFull } = useStudioStageControls(
    stageRef,
    copy.chrome.fullscreenUnavailable,
    p.onAnnounce,
  );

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

  return (
    <div ref={stageRef} className={styles.monitor} data-testid="studio-stage-panel">
      <figure className={styles.stage} aria-label={copy.chrome.stageLabel}>
        <div className={styles.ratio} data-testid="viewport-frame" data-aspect={p.aspectId}>
          <canvas
            ref={videoCanvasRef}
            className={styles.canvas}
            data-testid="viewport-canvas"
            width={p.stageWidthPx}
            height={p.stageHeightPx}
            aria-label={copy.chrome.stageLabel}
          />
          <canvas
            ref={gizmoCanvasRef}
            className={styles.gizmoCanvas}
            data-testid="viewport-gizmo-canvas"
            width={p.stageWidthPx}
            height={p.stageHeightPx}
            aria-label={copy.chrome.stageLabel}
          />
          <div className={styles.hudTop}>
            <span className={styles.hudPill}>
              <span className={styles.hudDot} aria-hidden="true" />
              <span>{copy.chrome.programLabel}</span>
            </span>
            <button
              type="button"
              className={styles.hudBtn}
              data-testid="stage-fullscreen"
              aria-pressed={isFull}
              aria-label={isFull ? copy.chrome.fullscreenExit : copy.chrome.fullscreenEnter}
              onClick={() => void toggleFull()}
            >
              {isFull ? (
                <Minimize2 aria-hidden="true" className="size-4" />
              ) : (
                <Maximize2 aria-hidden="true" className="size-4" />
              )}
            </button>
          </div>
          <div className={styles.hudBottom}>
            <span ref={driftRef} className={styles.hudPill} data-testid="stage-sync-readout">
              00:00:00:00 · Δ0.0ms
            </span>
            <span className={styles.hudPill}>{p.aspectId}</span>
          </div>
        </div>
      </figure>
    </div>
  );
}
