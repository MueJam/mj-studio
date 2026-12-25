"use client";

import { ClipboardPaste, Copy, Files, Trash2, VolumeX } from "lucide-react";
import type { MobileStudioCopy } from "./mobile-copy";

export interface MobileClipActionStripProps {
  readonly copy: MobileStudioCopy;
  readonly hasSelection: boolean;
  readonly canExtractAudio: boolean;
  readonly onCopy: () => void;
  readonly onPaste: () => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly onExtractAudio: () => void;
}

const CHIP =
  "mj-focus-ring inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xs border border-border-subtle bg-paper px-3 text-label font-semibold text-ink hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-45";

export function MobileClipActionStrip(p: MobileClipActionStripProps) {
  return (
    <div
      role="toolbar"
      aria-label={p.copy.clipActionsLabel}
      data-testid="mobile-clip-action-strip"
      className="flex items-center gap-1.5 overflow-x-auto border-t border-border-subtle bg-paper-raised ps-[max(0.75rem,env(safe-area-inset-left))] pe-[max(0.75rem,env(safe-area-inset-right))] py-1.5"
    >
      <button type="button" className={CHIP} disabled={!p.hasSelection} onClick={p.onCopy}>
        <Copy aria-hidden="true" className="size-4" />
        <span>{p.copy.copy}</span>
      </button>
      <button type="button" className={CHIP} onClick={p.onPaste}>
        <ClipboardPaste aria-hidden="true" className="size-4" />
        <span>{p.copy.paste}</span>
      </button>
      <button type="button" className={CHIP} disabled={!p.hasSelection} onClick={p.onDuplicate}>
        <Files aria-hidden="true" className="size-4" />
        <span>{p.copy.duplicate}</span>
      </button>
      <button type="button" className={CHIP} disabled={!p.hasSelection} onClick={p.onDelete}>
        <Trash2 aria-hidden="true" className="size-4" />
        <span>{p.copy.remove}</span>
      </button>
      <button
        type="button"
        className={CHIP}
        disabled={!p.canExtractAudio}
        onClick={p.onExtractAudio}
      >
        <VolumeX aria-hidden="true" className="size-4" />
        <span>{p.copy.extractAudio}</span>
      </button>
    </div>
  );
}
