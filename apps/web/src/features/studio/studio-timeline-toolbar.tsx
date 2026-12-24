import { useCallback, useRef, useState } from "react";
import { Bookmark, Magnet, MoreHorizontal, Plus, Trash2 } from "./studio-icons";
import { useDismissPopover } from "./studio-popover";
import { StudioStageTransport } from "./studio-stage-transport";
import { HistoryAndCutGroup, IconAction } from "./studio-timeline-toolbar-controls";
import { TimelineOverflowMenu } from "./studio-timeline-toolbar-overflow";
import type { SiteStudioTimelineToolbarProps } from "./studio-timeline-toolbar-types";
import { ZoomControl } from "./studio-timeline-toolbar-zoom";

export type {
  SiteStudioTimelineToolbarProps,
  TimelineToolbarActions,
} from "./studio-timeline-toolbar-types";

export function SiteStudioTimelineToolbar(p: SiteStudioTimelineToolbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismissPopover(menuRef, menuOpen, closeMenu, triggerRef);
  const hasSelection = p.selectedClipId !== null;

  return (
    <div className="studio__timeline-head">
      <div className="studio__timeline-left">
        <HistoryAndCutGroup
          canUndo={p.canUndo}
          canRedo={p.canRedo}
          hasSelection={hasSelection}
          model={p.model}
          timecodeRef={p.timecodeRef}
          actions={p.actions}
        />
      </div>

      <StudioStageTransport playing={p.playing} onTogglePlay={p.onTogglePlay} onStep={p.onStep} />

      <div className="studio__timeline-tools">
        <ZoomControl zoomPxPerSec={p.zoomPxPerSec} onZoomChange={p.onZoomChange} />
        <IconAction
          testId="timeline-add-audio-quick"
          label="Add audio track (stack layers)"
          onClick={() => p.actions.onAddTrack("audio")}
        >
          <Plus />
        </IconAction>
        <IconAction
          testId="timeline-add-bookmark"
          label="Add bookmark at playhead"
          onClick={p.actions.onAddBookmark}
        >
          <Bookmark />
        </IconAction>
        <IconAction
          testId="timeline-snap-toggle"
          label="Snap to clip edges"
          pressed={p.snapEnabled}
          onClick={p.actions.onToggleSnap}
        >
          <Magnet />
        </IconAction>
        <IconAction
          testId="timeline-delete"
          label="Delete selected clip or gap"
          disabled={!hasSelection}
          onClick={p.actions.onDelete}
        >
          <Trash2 />
        </IconAction>
        <div className="studio-timeline__more" ref={menuRef}>
          <button
            ref={triggerRef}
            type="button"
            className="studio-icon-btn studio-timeline__action"
            aria-label="More timeline actions"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="More actions"
            data-testid="timeline-more"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <MoreHorizontal />
          </button>
          {menuOpen ? (
            <TimelineOverflowMenu
              hasSelection={hasSelection}
              canExtractAudio={p.canExtractAudio === true}
              zoomPxPerSec={p.zoomPxPerSec}
              actions={p.actions}
              onZoomChange={p.onZoomChange}
              onClose={closeMenu}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
