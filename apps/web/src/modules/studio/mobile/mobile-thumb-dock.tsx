"use client";

import {
  Download,
  FolderOpen,
  Layers,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import type { IStudioPlaybackBridge } from "../../../studio-runtime/stage/types";
import type { MobileStudioCopy } from "./mobile-copy";
import { MobileTransportButton } from "./mobile-transport-button";

export type MobileSheetId = "inspector" | "tracks" | "media" | "export";

export interface MobileThumbDockProps {
  readonly copy: MobileStudioCopy;
  readonly bridge: IStudioPlaybackBridge;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasSelection: boolean;
  readonly onStepSec: (deltaSec: number) => void;
  readonly onSplit: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onOpenSheet: (sheet: MobileSheetId) => void;
}

const ICON_BTN =
  "mj-focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xs border border-border-subtle bg-paper text-ink hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-45";
const SHEET_BTN =
  "mj-focus-ring inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xs border border-border-subtle bg-paper px-2 text-label font-semibold text-ink hover:bg-paper-deep";

export function MobileThumbDock(p: MobileThumbDockProps) {
  return (
    <nav
      aria-label={p.copy.dockLabel}
      data-testid="mobile-thumb-dock"
      className="flex flex-col gap-2 border-t border-border-subtle bg-paper-raised ps-[max(0.75rem,env(safe-area-inset-left))] pe-[max(0.75rem,env(safe-area-inset-right))] pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          className={ICON_BTN}
          aria-label={p.copy.prev}
          onClick={() => p.onStepSec(-1)}
        >
          <SkipBack aria-hidden="true" className="size-4" />
        </button>
        <MobileTransportButton copy={p.copy} bridge={p.bridge} />
        <button
          type="button"
          className={ICON_BTN}
          aria-label={p.copy.next}
          onClick={() => p.onStepSec(1)}
        >
          <SkipForward aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className={ICON_BTN}
          aria-label={p.copy.split}
          data-testid="mobile-split-btn"
          disabled={!p.hasSelection}
          onClick={p.onSplit}
        >
          <Scissors aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className={ICON_BTN}
          aria-label={p.copy.undo}
          disabled={!p.canUndo}
          onClick={p.onUndo}
        >
          <Undo2 aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className={ICON_BTN}
          aria-label={p.copy.redo}
          disabled={!p.canRedo}
          onClick={p.onRedo}
        >
          <Redo2 aria-hidden="true" className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          className={SHEET_BTN}
          data-testid="open-mobile-inspector"
          onClick={() => p.onOpenSheet("inspector")}
        >
          <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{p.copy.inspector}</span>
        </button>
        <button
          type="button"
          className={SHEET_BTN}
          data-testid="open-mobile-tracks"
          onClick={() => p.onOpenSheet("tracks")}
        >
          <Layers aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{p.copy.tracks}</span>
        </button>
        <button
          type="button"
          className={SHEET_BTN}
          data-testid="open-mobile-media"
          onClick={() => p.onOpenSheet("media")}
        >
          <FolderOpen aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{p.copy.media}</span>
        </button>
        <button
          type="button"
          className={SHEET_BTN}
          data-testid="open-mobile-export"
          onClick={() => p.onOpenSheet("export")}
        >
          <Download aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{p.copy.exportCta}</span>
        </button>
      </div>
    </nav>
  );
}
