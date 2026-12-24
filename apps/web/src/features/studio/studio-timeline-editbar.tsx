import type { TimelineToolbarActions } from "./studio-timeline-toolbar";

export interface SiteStudioTimelineEditbarProps {
  readonly selectedClipId: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly snapEnabled: boolean;
  readonly canExtractAudio?: boolean;
  readonly actions: TimelineToolbarActions;
}

interface EditButtonProps {
  readonly testId: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly onClick: () => void;
}

function EditButton({ testId, label, disabled, pressed, onClick }: EditButtonProps) {
  return (
    <button
      type="button"
      className="studio-tl-btn"
      data-testid={testId}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function SiteStudioTimelineEditbar({
  selectedClipId,
  canUndo,
  canRedo,
  snapEnabled,
  canExtractAudio = false,
  actions,
}: SiteStudioTimelineEditbarProps) {
  const hasSelection = selectedClipId !== null;
  return (
    <div className="studio__timeline-editbar" role="toolbar" aria-label="Timeline editing">
      <EditButton
        testId="timeline-undo"
        label="Undo"
        disabled={!canUndo}
        onClick={actions.onUndo}
      />
      <EditButton
        testId="timeline-redo"
        label="Redo"
        disabled={!canRedo}
        onClick={actions.onRedo}
      />
      <EditButton
        testId="timeline-split"
        label="Split"
        disabled={!hasSelection}
        onClick={actions.onSplit}
      />
      <EditButton
        testId="timeline-delete"
        label="Delete"
        disabled={!hasSelection}
        onClick={actions.onDelete}
      />
      <EditButton
        testId="timeline-lift"
        label="Lift"
        disabled={!hasSelection}
        onClick={actions.onLift}
      />
      <EditButton
        testId="timeline-duplicate"
        label="Duplicate"
        disabled={!hasSelection}
        onClick={actions.onDuplicate}
      />
      <EditButton
        testId="timeline-copy"
        label="Copy"
        disabled={!hasSelection}
        onClick={actions.onCopy}
      />
      <EditButton
        testId="timeline-cut"
        label="Cut"
        disabled={!hasSelection}
        onClick={actions.onCut}
      />
      <EditButton testId="timeline-paste" label="Paste" onClick={actions.onPaste} />
      {actions.onExtractAudio !== undefined ? (
        <EditButton
          testId="timeline-extract-audio"
          label="Extract Audio"
          disabled={!canExtractAudio}
          onClick={actions.onExtractAudio}
        />
      ) : null}
      <EditButton testId="timeline-add-bookmark" label="Bookmark" onClick={actions.onAddBookmark} />
      <EditButton
        testId="timeline-snap-toggle"
        label="Snap"
        pressed={snapEnabled}
        onClick={actions.onToggleSnap}
      />
      <EditButton
        testId="timeline-add-overlay"
        label="+Overlay"
        onClick={() => actions.onAddTrack("overlay")}
      />
      <EditButton
        testId="timeline-add-audio"
        label="+Audio"
        onClick={() => actions.onAddTrack("audio")}
      />
      <EditButton
        testId="timeline-add-caption"
        label="+Caption"
        onClick={() => actions.onAddTrack("caption")}
      />
    </div>
  );
}
