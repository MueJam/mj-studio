import {
  MAX_TIMELINE_ZOOM_PX_PER_SEC,
  MIN_TIMELINE_ZOOM_PX_PER_SEC,
  ZOOM_PRESETS_PX_PER_SEC,
  type ZoomPresetPxPerSec,
} from "../timeline/types";
import { Minus, Plus } from "./studio-icons";

export function ZoomControl(p: {
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: compact slider + stepper zoom group
    <div className="studio-zoom-control" role="group" aria-label="Timeline zoom controls">
      <button
        type="button"
        className="studio-zoom-control__btn"
        aria-label="Zoom timeline out"
        title="Zoom out timeline"
        data-testid="timeline-zoom-out"
        disabled={p.zoomPxPerSec <= MIN_TIMELINE_ZOOM_PX_PER_SEC}
        onClick={() => p.onZoomChange(p.zoomPxPerSec / 1.25)}
      >
        <Minus />
      </button>
      <input
        type="range"
        className="studio-zoom-control__slider"
        min={MIN_TIMELINE_ZOOM_PX_PER_SEC}
        max={MAX_TIMELINE_ZOOM_PX_PER_SEC}
        step={4}
        value={Math.round(p.zoomPxPerSec)}
        aria-label="Timeline zoom"
        title="Drag to zoom timeline"
        data-testid="timeline-zoom-slider"
        onChange={(event) => p.onZoomChange(Number(event.target.value))}
      />
      <button
        type="button"
        className="studio-zoom-control__btn"
        aria-label="Zoom timeline in"
        title="Zoom in timeline"
        data-testid="timeline-zoom-in"
        disabled={p.zoomPxPerSec >= MAX_TIMELINE_ZOOM_PX_PER_SEC}
        onClick={() => p.onZoomChange(p.zoomPxPerSec * 1.25)}
      >
        <Plus />
      </button>
    </div>
  );
}

export function ZoomPresets(p: {
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly onPick: (preset: ZoomPresetPxPerSec) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: compact preset button group
    <div className="studio__zoom" role="group" aria-label="Timeline zoom">
      {ZOOM_PRESETS_PX_PER_SEC.map((preset) => (
        <button
          key={preset}
          type="button"
          className="studio__zoom-btn"
          data-testid={`timeline-zoom-${preset}`}
          aria-pressed={Math.abs(p.zoomPxPerSec - preset) < 0.5}
          onClick={() => p.onPick(preset)}
        >
          {preset}
          <small>px/s</small>
        </button>
      ))}
    </div>
  );
}
