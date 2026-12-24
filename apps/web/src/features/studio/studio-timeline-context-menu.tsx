import { type ReactNode, useEffect, useRef } from "react";
import { AudioLines, Copy, GitMerge, Layers, Scissors, Trash2, X } from "./studio-icons";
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
  readonly children: ReactNode;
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
      {props.children}
      <span>{props.label}</span>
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
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => menuRef.current?.focus());
    const handlePointer = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target !== null && menuRef.current?.contains(target) === true) return;
      onClose();
    };
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", handlePointer, true);
    document.addEventListener("keydown", handleKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", handlePointer, true);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);
  const run = (fn?: () => void) => () => {
    fn?.();
    onClose();
  };
  return (
    <div
      ref={menuRef}
      className="studio-popover studio-tl-menu"
      role="menu"
      aria-label={`Actions for ${clipLabel}`}
      data-testid="timeline-context-menu"
      tabIndex={-1}
    >
      <span className="studio-tl-menu__title">{clipLabel}</span>
      {actions.onMergeNext !== undefined ? (
        <MenuButton
          testId="ctx-merge"
          label="Merge with next clip"
          onClick={run(actions.onMergeNext)}
        >
          <GitMerge />
        </MenuButton>
      ) : null}
      <MenuButton testId="ctx-split" label="Split at playhead" onClick={run(actions.onSplit)}>
        <Scissors />
      </MenuButton>
      <MenuButton testId="ctx-duplicate" label="Duplicate" onClick={run(actions.onDuplicate)}>
        <Copy />
      </MenuButton>
      <MenuButton testId="ctx-copy" label="Copy" onClick={run(actions.onCopy)}>
        <Copy />
      </MenuButton>
      <MenuButton testId="ctx-cut" label="Cut" onClick={run(actions.onCut)}>
        <Scissors />
      </MenuButton>
      <MenuButton testId="ctx-delete" label="Delete" onClick={run(actions.onDelete)}>
        <Trash2 />
      </MenuButton>
      <MenuButton testId="ctx-lift" label="Lift to gap" onClick={run(actions.onLift)}>
        <Layers />
      </MenuButton>
      {actions.onExtractAudio !== undefined ? (
        <MenuButton
          testId="ctx-extract-audio"
          label="Extract audio"
          disabled={!canExtractAudio}
          onClick={run(actions.onExtractAudio)}
        >
          <AudioLines />
        </MenuButton>
      ) : null}
      <hr className="studio-tl-menu__separator" />
      <MenuButton testId="ctx-close" label="Close" onClick={onClose}>
        <X />
      </MenuButton>
    </div>
  );
}
