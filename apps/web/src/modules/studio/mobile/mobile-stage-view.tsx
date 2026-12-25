"use client";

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
import type { MobileStudioCopy } from "./mobile-copy";

export interface MobileStageViewProps {
  readonly copy: MobileStudioCopy;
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

const ASPECT_CLASS: Readonly<Record<StudioAspectId, string>> = {
  "16:9": "aspect-video",
  "9:16": "aspect-[9/16] max-w-52",
  "1:1": "aspect-square max-w-72",
  "4:5": "aspect-[4/5] max-w-64",
};

export function MobileStageView(p: MobileStageViewProps) {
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

  return (
    <section
      aria-label={p.copy.stageLabel}
      data-testid="mobile-stage-view"
      className="flex items-center justify-center bg-paper-deep px-3 py-2"
    >
      <div
        data-testid="viewport-frame"
        data-aspect={p.aspectId}
        className={`relative ${ASPECT_CLASS[p.aspectId]} max-h-[38dvh] w-full max-w-2xl overflow-hidden rounded-sm border border-border-subtle bg-stage`}
      >
        <canvas
          ref={videoCanvasRef}
          data-testid="viewport-canvas"
          width={p.stageWidthPx}
          height={p.stageHeightPx}
          aria-label={p.copy.stageLabel}
          className="block h-full w-full object-contain"
        />
        <canvas
          ref={gizmoCanvasRef}
          data-testid="viewport-gizmo-canvas"
          width={p.stageWidthPx}
          height={p.stageHeightPx}
          aria-label={p.copy.gizmoLabel}
          className="absolute inset-0 h-full w-full"
        />
        <span
          ref={driftRef}
          data-testid="mobile-stage-readout"
          className="pointer-events-none absolute inset-x-2 bottom-2 w-fit rounded-full bg-stage/80 px-2 py-0.5 font-mono text-label font-semibold text-on-dark tabular-nums"
        >
          00:00:00:00 · Δ0.0ms
        </span>
      </div>
    </section>
  );
}
