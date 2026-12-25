import type { ReactNode } from "react";
import { useStudioCopy } from "./studio-copy";
import { Bookmark, Layers, MousePointer2, Type } from "./studio-icons";

export interface StudioTopbarToolsProps {
  readonly hasSelection: boolean;
  readonly onClearSelection: () => void;
  readonly onAddCaption: () => void;
  readonly onAddOverlay: () => void;
  readonly onAddBookmark: () => void;
  readonly onOpenDiff?: () => void;
}

function QuickTool(p: {
  readonly label: string;
  readonly testId: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="studio-icon-btn studio-topbar__tool"
      aria-label={p.label}
      title={p.label}
      disabled={p.disabled}
      data-testid={p.testId}
      onClick={p.onClick}
    >
      {p.children}
    </button>
  );
}

export function StudioTopbarTools(p: StudioTopbarToolsProps) {
  const copy = useStudioCopy();
  return (
    <div className="studio-topbar__tools" role="toolbar" aria-label="Quick tools">
      <QuickTool
        label="Deselect clip"
        testId="quick-select"
        disabled={!p.hasSelection}
        onClick={p.onClearSelection}
      >
        <MousePointer2 />
      </QuickTool>
      <QuickTool label="Add caption track" testId="quick-caption" onClick={p.onAddCaption}>
        <Type />
      </QuickTool>
      <QuickTool label="Add overlay track" testId="quick-overlay" onClick={p.onAddOverlay}>
        <Layers />
      </QuickTool>
      <QuickTool label="Add bookmark at playhead" testId="quick-bookmark" onClick={p.onAddBookmark}>
        <Bookmark />
      </QuickTool>
      {p.onOpenDiff !== undefined ? (
        <button
          type="button"
          className="studio-recipes__btn"
          data-testid="open-diff-drawer"
          aria-label="Open Visual Timeline Diff"
          onClick={p.onOpenDiff}
        >
          {copy.diff}
        </button>
      ) : null}
    </div>
  );
}
