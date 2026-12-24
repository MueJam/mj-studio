import type { ZoomPresetPxPerSec } from "../timeline/types";
import {
  AudioLines,
  Captions,
  Clipboard,
  Copy,
  GitMerge,
  Layers,
  Plus,
  Scissors,
} from "./studio-icons";
import { OverflowItem } from "./studio-timeline-toolbar-controls";
import type { TimelineToolbarActions } from "./studio-timeline-toolbar-types";
import { ZoomPresets } from "./studio-timeline-toolbar-zoom";

export interface TimelineOverflowMenuProps {
  readonly hasSelection: boolean;
  readonly canExtractAudio: boolean;
  readonly zoomPxPerSec: ZoomPresetPxPerSec;
  readonly actions: TimelineToolbarActions;
  readonly onZoomChange: (zoom: ZoomPresetPxPerSec) => void;
  readonly onClose: () => void;
}

export function TimelineOverflowMenu(p: TimelineOverflowMenuProps) {
  const run = (fn: () => void) => (): void => {
    p.onClose();
    fn();
  };
  return (
    <div
      className="studio-popover studio-tl-overflow"
      role="menu"
      aria-label="More timeline actions"
      data-testid="timeline-more-menu"
    >
      <p className="studio-tl-menu__title">Edit clip</p>
      {p.actions.onMergeNext !== undefined ? (
        <OverflowItem
          testId="timeline-merge-next"
          label="Merge with next clip"
          disabled={!p.hasSelection}
          onClick={run(p.actions.onMergeNext)}
        >
          <GitMerge />
        </OverflowItem>
      ) : null}
      <OverflowItem
        testId="timeline-duplicate"
        label="Duplicate"
        disabled={!p.hasSelection}
        onClick={run(p.actions.onDuplicate)}
      >
        <Copy />
      </OverflowItem>
      <OverflowItem
        testId="timeline-copy"
        label="Copy"
        disabled={!p.hasSelection}
        onClick={run(p.actions.onCopy)}
      >
        <Copy />
      </OverflowItem>
      <OverflowItem
        testId="timeline-cut"
        label="Cut"
        disabled={!p.hasSelection}
        onClick={run(p.actions.onCut)}
      >
        <Scissors />
      </OverflowItem>
      <OverflowItem testId="timeline-paste" label="Paste" onClick={run(p.actions.onPaste)}>
        <Clipboard />
      </OverflowItem>
      <OverflowItem
        testId="timeline-lift"
        label="Lift to gap"
        disabled={!p.hasSelection}
        onClick={run(p.actions.onLift)}
      >
        <Layers />
      </OverflowItem>
      {p.actions.onExtractAudio !== undefined ? (
        <OverflowItem
          testId="timeline-extract-audio"
          label="Extract audio"
          disabled={!p.canExtractAudio}
          onClick={run(p.actions.onExtractAudio)}
        >
          <AudioLines />
        </OverflowItem>
      ) : null}

      <hr className="studio-tl-menu__separator" />
      <p className="studio-tl-menu__title">Add track</p>
      <OverflowItem
        testId="timeline-add-overlay"
        label="Video overlay"
        onClick={run(() => p.actions.onAddTrack("overlay"))}
      >
        <Plus />
      </OverflowItem>
      <OverflowItem
        testId="timeline-add-audio"
        label="New audio track"
        onClick={run(() => p.actions.onAddTrack("audio"))}
      >
        <Plus />
      </OverflowItem>
      <OverflowItem
        testId="timeline-add-caption"
        label="Caption track"
        onClick={run(() => p.actions.onAddTrack("caption"))}
      >
        <Captions />
      </OverflowItem>

      <hr className="studio-tl-menu__separator" />
      <p className="studio-tl-menu__title">Timeline zoom</p>
      <ZoomPresets
        zoomPxPerSec={p.zoomPxPerSec}
        onPick={(preset) => {
          p.onZoomChange(preset);
          p.onClose();
        }}
      />
    </div>
  );
}
