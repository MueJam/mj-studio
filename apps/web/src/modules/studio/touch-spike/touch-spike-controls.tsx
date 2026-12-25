"use client";

import { Minus, Plus, ZoomIn, ZoomOut } from "lucide-react";
import { Button, IconButton } from "../../../components/ui";
import type { StudioCopy } from "../runtime-bridge/studio-copy";
import { formatSpikeTimecode, SPIKE_FRAME_FLICKS, type TouchSpikeState } from "./touch-spike-model";

const TRIM_STEP_FLICKS = SPIKE_FRAME_FLICKS * 15;

export function TouchSpikeHeader({
  copy,
  state,
  onZoom,
}: {
  readonly copy: StudioCopy;
  readonly state: TouchSpikeState;
  readonly onZoom: (factor: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 font-mono text-sm text-ink">
        <span className="text-ink-muted">{copy.playheadLabel}:</span>
        <output data-testid="spike-timecode">{formatSpikeTimecode(state.playheadFlicks)}</output>
      </div>
      <div className="flex items-center gap-2">
        <IconButton
          label={copy.zoomOut}
          icon={<ZoomOut size={18} aria-hidden="true" />}
          data-testid="spike-zoom-out"
          onClick={() => onZoom(0.5)}
        />
        <span className="min-w-12 text-center font-mono text-xs text-ink" data-testid="spike-zoom">
          {state.zoom}x
        </span>
        <IconButton
          label={copy.zoomIn}
          icon={<ZoomIn size={18} aria-hidden="true" />}
          data-testid="spike-zoom-in"
          onClick={() => onZoom(2)}
        />
      </div>
    </div>
  );
}

export function TouchSpikeControls({
  copy,
  state,
  onSelectClip,
  onTrimEdge,
}: {
  readonly copy: StudioCopy;
  readonly state: TouchSpikeState;
  readonly onSelectClip: (clipId: string) => void;
  readonly onTrimEdge: (edge: "start" | "end", deltaFlicks: number) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {state.clips.map((clip) => (
          <Button
            key={clip.id}
            type="button"
            variant={clip.id === state.selectedClipId ? "primary" : "secondary"}
            aria-pressed={clip.id === state.selectedClipId}
            data-testid={`spike-clip-${clip.id}`}
            onClick={() => onSelectClip(clip.id)}
          >
            {clip.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          data-testid="spike-trim-start-minus"
          onClick={() => onTrimEdge("start", -TRIM_STEP_FLICKS)}
        >
          <Minus size={16} aria-hidden="true" />
          {copy.trimStartLabel}
        </Button>
        <Button
          type="button"
          variant="secondary"
          data-testid="spike-trim-end-minus"
          onClick={() => onTrimEdge("end", -TRIM_STEP_FLICKS)}
        >
          <Minus size={16} aria-hidden="true" />
          {copy.trimEndLabel}
        </Button>
        <Button
          type="button"
          variant="secondary"
          data-testid="spike-trim-end-plus"
          onClick={() => onTrimEdge("end", TRIM_STEP_FLICKS)}
        >
          <Plus size={16} aria-hidden="true" />
          {copy.trimEndLabel}
        </Button>
      </div>
    </>
  );
}
