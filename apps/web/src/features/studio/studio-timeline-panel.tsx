import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { type KeyboardEvent, useMemo, useRef } from "react";
import type { TimelineViewModel, ZoomPresetPxPerSec } from "../timeline/types";
import { useCanvasTimeline } from "../timeline/use-canvas-timeline";
import { useTimelineMediaDrop } from "./use-timeline-drop";

export interface SiteStudioTimelinePanelProps {
  readonly model: TimelineViewModel;
  readonly clockReader: IAudioClockReader;
  readonly selectedClipId: string | null;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly theme: "dark" | "light";
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onDropMedia: (itemId: string, startFlicks: number) => void;
}

const ZOOM_PRESETS: readonly ZoomPresetPxPerSec[] = [24, 48, 96, 192];

export function SiteStudioTimelinePanel({
  model,
  clockReader,
  selectedClipId,
  zoomPxPerSec,
  theme,
  onZoomChange,
  onSeekFlicks,
  onDropMedia,
}: SiteStudioTimelinePanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const options = useMemo(
    () => ({ zoomPxPerSec, scrollLeftPx: 0, selectedClipId }),
    [zoomPxPerSec, selectedClipId],
  );
  const { handlePointerDown } = useCanvasTimeline({
    canvasRef,
    timecodeRef,
    clockReader,
    model,
    options,
    theme,
    onDiscreteSeek: onSeekFlicks,
  });
  const drop = useTimelineMediaDrop({ model, zoomPxPerSec, canvasRef, onDropMedia });
  const stepFlicks = Math.round(
    (FLICKS_PER_SECOND * Math.max(1, model.fpsDen)) / Math.max(1, model.fpsNum),
  );
  const clipCount = model.tracks.reduce((count, track) => count + track.items.length, 0);

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>): void => {
    const cur = clockReader.getPlayheadFlicks();
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = Math.max(0, cur - stepFlicks);
    else if (event.key === "ArrowRight") next = Math.min(model.durationFlicks, cur + stepFlicks);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = model.durationFlicks;
    if (next === null) return;
    event.preventDefault();
    event.currentTarget.setAttribute("aria-valuenow", String(next));
    onSeekFlicks(next);
  };

  return (
    <section
      className="studio__timeline"
      aria-label="Timeline"
      data-testid="timeline-panel"
      data-clip-count={clipCount}
      data-drop-active={drop.dropActive ? "true" : "false"}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
    >
      <div className="studio__timeline-head">
        <div className="studio__timeline-left">
          <span className="studio__track-title">Timeline</span>
          <span className="studio__timeline-meta">
            {model.tracks.length} tracks · {clipCount} clips
          </span>
        </div>
        <span className="studio__scene-pill">Main scene</span>
        <div className="studio__timeline-tools">
          <span ref={timecodeRef} className="studio__timecode" data-testid="timeline-timecode">
            00:00:00:00
          </span>
          {/* biome-ignore lint/a11y/useSemanticElements: compact zoom toggle group, not a form field */}
          <div className="studio__zoom" role="group" aria-label="Timeline zoom">
            {ZOOM_PRESETS.map((preset) => (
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
      </div>
      <div className="studio__timeline-body">
        <div className="studio__lane-scroll">
          <canvas
            id="timeline-canvas"
            ref={canvasRef}
            className="studio-timeline-canvas"
            data-testid="timeline-canvas"
            data-zoom={zoomPxPerSec}
            tabIndex={0}
            role="slider"
            aria-label="Timeline playhead"
            aria-valuemin={0}
            aria-valuemax={model.durationFlicks}
            aria-valuenow={0}
            onPointerDown={(event) => handlePointerDown(event.clientX)}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
    </section>
  );
}
