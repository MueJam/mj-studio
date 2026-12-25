"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { Button } from "../../../components/ui/button";
import { Sheet } from "../../../components/ui/dialog";
import { Field, Select } from "../../../components/ui/field";
import { Notice } from "../../../components/ui/notice";
import { STUDIO_ASPECT_IDS, type StudioAspectId } from "../../../studio-runtime/stage/types";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import { frameDurationFlicks } from "../../../studio-runtime/timeline/timeline-queries";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineViewModel,
} from "../../../studio-runtime/timeline/types";
import type { MobileStudioCopy } from "./mobile-copy";

export interface MobileInspectorSheetProps {
  readonly open: boolean;
  readonly copy: MobileStudioCopy;
  readonly model: TimelineViewModel;
  readonly track: TimelineTrackView | null;
  readonly item: TimelineItemView | null;
  readonly aspectId: StudioAspectId;
  readonly previewQuality: "full" | "half" | "quarter";
  readonly controller: TimelineController;
  readonly onAspectChange: (next: StudioAspectId) => void;
  readonly onQualityChange: (next: "full" | "half" | "quarter") => void;
  readonly onClose: () => void;
}

export function MobileInspectorSheet(p: MobileInspectorSheetProps) {
  const step = frameDurationFlicks(p.model);
  const clip = p.item?.kind === "clip" ? p.item : null;
  const muted = p.track?.muted === true;

  const nudge = (edge: "start" | "end", dir: -1 | 1) => {
    if (clip === null) return;
    if (edge === "start") {
      const nextStart = Math.max(0, clip.startFlicks + dir * step);
      const delta = nextStart - clip.startFlicks;
      const nextDur = Math.max(step, clip.durationFlicks - delta);
      const nextSrcIn = Math.max(0, (clip.sourceInFlicks ?? 0) + delta);
      p.controller.trimClip(clip.id, "left", nextStart, nextDur, nextSrcIn);
      return;
    }
    const nextDur = Math.max(step, clip.durationFlicks + dir * step);
    p.controller.trimClip(clip.id, "right", clip.startFlicks, nextDur, clip.sourceInFlicks ?? 0);
  };

  return (
    <Sheet
      side="bottom"
      open={p.open}
      onOpenChange={(next) => {
        if (!next) p.onClose();
      }}
      title={p.copy.inspector}
      closeLabel={p.copy.close}
    >
      <div className="flex flex-col gap-3" data-testid="mobile-inspector-sheet">
        {clip === null ? (
          <Notice tone="info">{p.copy.selectClipPrompt}</Notice>
        ) : (
          <div className="flex flex-col gap-2 rounded-xs border border-border-subtle bg-paper-raised p-3">
            <div className="flex items-center justify-between gap-2 text-small">
              <strong className="truncate text-ink">{clip.label}</strong>
              <span className="font-mono text-label text-ink-muted">
                {`${(clip.durationFlicks / FLICKS_PER_SECOND).toFixed(2)}s`}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" onClick={() => nudge("start", -1)}>
                {p.copy.trimStartMinus}
              </Button>
              <Button type="button" variant="secondary" onClick={() => nudge("start", 1)}>
                {p.copy.trimStartPlus}
              </Button>
              <Button type="button" variant="secondary" onClick={() => nudge("end", -1)}>
                {p.copy.trimEndMinus}
              </Button>
              <Button type="button" variant="secondary" onClick={() => nudge("end", 1)}>
                {p.copy.trimEndPlus}
              </Button>
            </div>
            {p.track !== null ? (
              <Button
                type="button"
                variant="secondary"
                aria-pressed={muted}
                onClick={() => p.controller.toggleMute(p.track?.trackId ?? "")}
              >
                {muted ? p.copy.unmuteTrack : p.copy.muteTrack}
              </Button>
            ) : null}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field label={p.copy.aspectLabel}>
            <Select
              value={p.aspectId}
              onChange={(e) => p.onAspectChange(e.target.value as StudioAspectId)}
            >
              {STUDIO_ASPECT_IDS.map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={p.copy.qualityLabel}>
            <Select
              value={p.previewQuality}
              onChange={(e) => p.onQualityChange(e.target.value as "full" | "half" | "quarter")}
            >
              <option value="full">{p.copy.qualityFull}</option>
              <option value="half">{p.copy.qualityHalf}</option>
              <option value="quarter">{p.copy.qualityQuarter}</option>
            </Select>
          </Field>
        </div>
      </div>
    </Sheet>
  );
}
