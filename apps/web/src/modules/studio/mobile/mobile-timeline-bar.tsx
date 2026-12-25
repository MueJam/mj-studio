"use client";

import { Minus, Plus } from "lucide-react";
import type { RefObject } from "react";
import type { MobileStudioCopy } from "./mobile-copy";

const ZOOM_BTN =
  "mj-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-xs border border-border-subtle bg-paper text-ink hover:bg-paper-deep";

export interface MobileTimelineBarProps {
  readonly copy: MobileStudioCopy;
  readonly zoom: number;
  readonly badgeRef: RefObject<HTMLSpanElement | null>;
  readonly onZoomOut: () => void;
  readonly onZoomIn: () => void;
}

export function MobileTimelineBar(p: MobileTimelineBarProps) {
  return (
    <div className="flex items-center justify-between gap-2 border-y border-border-subtle bg-paper-raised px-3 py-1">
      <div className="flex items-center gap-2">
        <span
          className="font-mono text-label font-semibold text-ink-muted"
          data-testid="mobile-zoom-readout"
        >
          {`${p.zoom.toFixed(2)}x`}
        </span>
        <span
          ref={p.badgeRef}
          hidden
          data-testid="mobile-long-press-badge"
          className="rounded-full bg-iris px-2 py-0.5 text-label font-semibold text-on-iris"
        >
          {p.copy.longPressActive}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={ZOOM_BTN}
          data-testid="mobile-zoom-out"
          aria-label={p.copy.zoomOut}
          onClick={p.onZoomOut}
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <button
          type="button"
          className={ZOOM_BTN}
          data-testid="mobile-zoom-in"
          aria-label={p.copy.zoomIn}
          onClick={p.onZoomIn}
        >
          <Plus aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
