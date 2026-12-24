import type { RefObject } from "react";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  TimelineViewModel,
} from "../timeline/types";
import type { IStudioPlaybackBridge, StudioMediaBinItem } from "../viewport/types";

export interface UseStageEnginesParams {
  readonly videoCanvasRef: RefObject<HTMLCanvasElement | null>;
  readonly gizmoCanvasRef: RefObject<HTMLCanvasElement | null>;
  readonly driftRef: RefObject<HTMLSpanElement | null>;
  readonly bridge: IStudioPlaybackBridge;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly selectedTrack: TimelineTrackView | null;
  readonly selectedItem: TimelineItemView | null;
  readonly stageWidthPx: number;
  readonly stageHeightPx: number;
  readonly onCommitTransform: (clipId: string, next: TimelineTransformView) => void;
  readonly onAnnounce: (message: string) => void;
}
