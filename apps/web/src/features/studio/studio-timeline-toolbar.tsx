import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { RefObject } from "react";
import {
  type TimelineViewModel,
  ZOOM_PRESETS_PX_PER_SEC,
  type ZoomPresetPxPerSec,
} from "../timeline/types";
import { SiteStudioTimelineEditbar } from "./studio-timeline-editbar";

export interface TimelineToolbarActions {
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onSplit: () => void;
  readonly onDelete: () => void;
  readonly onLift: () => void;
  readonly onDuplicate: () => void;
  readonly onCopy: () => void;
  readonly onCut: () => void;
  readonly onPaste: () => void;
  readonly onExtractAudio?: () => void;
  readonly onAddBookmark: () => void;
  readonly onToggleSnap: () => void;
  readonly onAddTrack: (kind: "overlay" | "audio" | "caption") => void;
}

export interface SiteStudioTimelineToolbarProps {
  readonly model: TimelineViewModel;
  readonly selectedClipId: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly snapEnabled: boolean;
  readonly canExtractAudio?: boolean;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly timecodeRef: RefObject<HTMLElement | null>;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly actions: TimelineToolbarActions;
}

function metaText(model: TimelineViewModel): string {
  const clipCount = model.tracks.reduce((count, track) => count + track.items.length, 0);
  const seconds = (model.durationFlicks / FLICKS_PER_SECOND).toFixed(1);
  return `${model.tracks.length} tracks · ${clipCount} clips · ${seconds}s`;
}

export function SiteStudioTimelineToolbar({
  model,
  selectedClipId,
  canUndo,
  canRedo,
  snapEnabled,
  canExtractAudio = false,
  zoomPxPerSec,
  timecodeRef,
  onZoomChange,
  actions,
}: SiteStudioTimelineToolbarProps) {
  return (
    <div className="studio__timeline-head">
      <div className="studio__timeline-left">
        <span className="studio__track-title">Timeline</span>
        <span className="studio__timeline-meta" data-testid="timeline-meta">
          {metaText(model)}
        </span>
      </div>
      <div className="studio__timeline-tools">
        <span ref={timecodeRef} className="studio__timecode" data-testid="timeline-timecode">
          00:00:00:00
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: compact zoom toggle group, not a form field */}
        <div className="studio__zoom" role="group" aria-label="Timeline zoom">
          {ZOOM_PRESETS_PX_PER_SEC.map((preset) => (
            <button
              key={preset}
              type="button"
              className="studio__zoom-btn"
              aria-pressed={zoomPxPerSec === preset}
              onClick={() => onZoomChange(preset)}
            >
              {preset}px
            </button>
          ))}
        </div>
      </div>
      <SiteStudioTimelineEditbar
        selectedClipId={selectedClipId}
        canUndo={canUndo}
        canRedo={canRedo}
        snapEnabled={snapEnabled}
        canExtractAudio={canExtractAudio}
        actions={actions}
      />
    </div>
  );
}
