import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { Badge, Button, Panel, PanelHeader } from "@muejam/ui";
import { type KeyboardEvent, useMemo, useRef } from "react";
import { type TimelineViewModel, ZOOM_PRESETS_PX_PER_SEC, type ZoomPresetPxPerSec } from "./types";
import { useCanvasTimeline } from "./use-canvas-timeline";

export interface TimelinePanelProps {
  readonly model: TimelineViewModel;
  readonly clockReader: IAudioClockReader;
  readonly selectedClipId: string | null;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly theme: "dark" | "light";
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly onSeekFlicks: (flicks: number) => void;
}

/** Bottom Canvas Timeline panel (`<= 150` LOC) reading SAB Atomics with 0 React re-renders/s. */
export function TimelinePanel({
  model,
  clockReader,
  selectedClipId,
  zoomPxPerSec,
  theme,
  onZoomChange,
  onSeekFlicks,
}: TimelinePanelProps) {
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

  const stepFlicks = Math.round(
    (FLICKS_PER_SECOND * Math.max(1, model.fpsDen)) / Math.max(1, model.fpsNum),
  );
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
    <Panel ariaLabel="Timeline" className="mj-area-timeline">
      <PanelHeader title="Timeline">
        <span ref={timecodeRef} className="mj-timecode" data-testid="timeline-timecode">
          00:00:00:00
        </span>
        <Badge>{`${model.tracks.length} tracks`}</Badge>
        <fieldset className="mj-segmented" aria-label="Timeline zoom">
          <legend className="mj-visually-hidden">Timeline zoom</legend>
          {ZOOM_PRESETS_PX_PER_SEC.map((preset) => (
            <Button
              key={preset}
              aria-pressed={zoomPxPerSec === preset}
              onClick={() => onZoomChange(preset)}
            >
              {`${preset}px`}
            </Button>
          ))}
        </fieldset>
      </PanelHeader>
      <div className="mj-timeline-wrap">
        <canvas
          id="timeline-canvas"
          ref={canvasRef}
          className="mj-timeline-canvas"
          data-testid="timeline-canvas"
          tabIndex={0}
          role="slider"
          aria-label="Timeline playhead"
          aria-valuemin={0}
          aria-valuemax={model.durationFlicks}
          aria-valuenow={0}
          onPointerDown={(e) => handlePointerDown(e.clientX)}
          onKeyDown={handleKeyDown}
        />
      </div>
    </Panel>
  );
}
