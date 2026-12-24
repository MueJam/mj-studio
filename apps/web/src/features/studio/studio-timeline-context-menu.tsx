import type { TimelineToolbarActions } from "./studio-timeline-toolbar";

export interface StudioTimelineContextMenuProps {
  readonly clipLabel: string;
  readonly canExtractAudio: boolean;
  readonly actions: TimelineToolbarActions;
  readonly onClose: () => void;
}

function MenuButton(props: {
  readonly testId: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className="studio-tl-menu__btn"
      data-testid={props.testId}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

/** CSP-safe right-click clip action menu (zero inline styles; docks above timeline lanes). */
export function StudioTimelineContextMenu({
  clipLabel,
  canExtractAudio,
  actions,
  onClose,
}: StudioTimelineContextMenuProps) {
  const run = (fn?: () => void) => () => {
    fn?.();
    onClose();
  };
  return (
    <div
      className="studio-tl-menu"
      role="menu"
      aria-label={`Actions for ${clipLabel}`}
      data-testid="timeline-context-menu"
    >
      <span className="studio-tl-menu__title">{clipLabel}</span>
      {actions.onExtractAudio !== undefined ? (
        <MenuButton
          testId="ctx-extract-audio"
          label="Extract Audio"
          disabled={!canExtractAudio}
          onClick={run(actions.onExtractAudio)}
        />
      ) : null}
      <MenuButton testId="ctx-split" label="Split" onClick={run(actions.onSplit)} />
      <MenuButton testId="ctx-duplicate" label="Duplicate" onClick={run(actions.onDuplicate)} />
      <MenuButton testId="ctx-copy" label="Copy" onClick={run(actions.onCopy)} />
      <MenuButton testId="ctx-cut" label="Cut" onClick={run(actions.onCut)} />
      <MenuButton testId="ctx-delete" label="Delete" onClick={run(actions.onDelete)} />
      <MenuButton testId="ctx-lift" label="Lift" onClick={run(actions.onLift)} />
      <MenuButton testId="ctx-close" label="Close" onClick={onClose} />
    </div>
  );
}
