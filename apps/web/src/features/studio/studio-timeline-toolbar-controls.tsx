import type { ReactNode, RefObject } from "react";
import type { TimelineViewModel } from "../timeline/types";
import { Redo2, Scissors, Undo2 } from "./studio-icons";
import { metaText } from "./studio-timeline-toolbar-types";

export function IconAction(p: {
  readonly testId: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="studio-icon-btn studio-timeline__action"
      data-testid={p.testId}
      aria-label={p.label}
      title={p.label}
      aria-pressed={p.pressed}
      disabled={p.disabled}
      onClick={p.onClick}
    >
      {p.children}
    </button>
  );
}

export function OverflowItem(p: {
  readonly testId: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className="studio-tl-menu__btn"
      data-testid={p.testId}
      disabled={p.disabled}
      onClick={p.onClick}
    >
      {p.children}
      <span>{p.label}</span>
    </button>
  );
}

export function HistoryAndCutGroup(p: {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasSelection: boolean;
  readonly model: TimelineViewModel;
  readonly timecodeRef: RefObject<HTMLElement | null>;
  readonly actions: {
    readonly onUndo: () => void;
    readonly onRedo: () => void;
    readonly onSplit: () => void;
  };
}) {
  const meta = metaText(p.model);
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: compact icon toolbar group */}
      <div className="studio-timeline__group" role="group" aria-label="History and cut">
        <IconAction
          testId="timeline-undo"
          label="Undo"
          disabled={!p.canUndo}
          onClick={p.actions.onUndo}
        >
          <Undo2 />
        </IconAction>
        <IconAction
          testId="timeline-redo"
          label="Redo"
          disabled={!p.canRedo}
          onClick={p.actions.onRedo}
        >
          <Redo2 />
        </IconAction>
        <span className="studio-timeline__rule" aria-hidden="true" />
        <IconAction
          testId="timeline-split"
          label="Split at playhead"
          disabled={!p.hasSelection}
          onClick={p.actions.onSplit}
        >
          <Scissors />
        </IconAction>
      </div>
      <div className="studio__timeline-clocks">
        <span ref={p.timecodeRef} className="studio__timecode" data-testid="timeline-timecode">
          00:00:00:00
        </span>
        <span className="studio__timeline-meta" data-testid="timeline-meta" title={meta}>
          {meta}
        </span>
      </div>
    </>
  );
}
