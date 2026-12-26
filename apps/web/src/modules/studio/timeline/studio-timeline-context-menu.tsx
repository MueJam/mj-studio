"use client";

import { MoreHorizontal } from "lucide-react";
import type { RefObject } from "react";
import { Menu, type MenuItem } from "../../../components/ui/menu";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";
import { useStudioCopy } from "../chrome/copy";

export interface StudioTimelineContextMenuProps {
  readonly menuHostRef: RefObject<HTMLDivElement | null>;
  readonly hasSelection: boolean;
  readonly canExtractAudio: boolean;
  readonly controller: TimelineController;
}

/**
 * Zero-inline-style context menu anchored to the toolbar Clip Actions button via CSS Anchor
 * Positioning (`components/ui/menu.tsx`). Canvas contextmenu / Shift+F10 clicks the trigger.
 */
export function StudioTimelineContextMenu({
  menuHostRef,
  hasSelection,
  canExtractAudio,
  controller,
}: StudioTimelineContextMenuProps) {
  const copy = useStudioCopy();
  const items: readonly MenuItem[] = [
    {
      id: "split",
      label: copy.timeline.split,
      disabled: !hasSelection,
      onSelect: controller.split,
    },
    {
      id: "duplicate",
      label: copy.timeline.duplicate,
      disabled: !hasSelection,
      onSelect: controller.duplicate,
    },
    {
      id: "extract-audio",
      label: copy.inspector.extractAudio,
      disabled: !canExtractAudio,
      onSelect: controller.extractAudio,
    },
    {
      id: "remove",
      label: copy.timeline.remove,
      disabled: !hasSelection,
      destructive: true,
      onSelect: controller.remove,
    },
  ];

  return (
    <div ref={menuHostRef} data-testid="timeline-clip-actions-host">
      <Menu
        align="end"
        label={copy.timeline.clipActions}
        items={items}
        triggerClassName="min-h-9 rounded-full border border-border-subtle bg-paper px-3 text-label font-semibold text-ink hover:bg-paper-deep"
        trigger={
          <span className="inline-flex items-center gap-1.5">
            <MoreHorizontal aria-hidden="true" className="size-4" />
            <span>{copy.timeline.clipActions}</span>
          </span>
        }
      />
    </div>
  );
}
