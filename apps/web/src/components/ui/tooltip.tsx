"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cx } from "../../lib/cx";

export interface TooltipProps {
  readonly content: ReactNode;
  readonly children: ReactNode;
  readonly delayMs?: number;
  readonly className?: string;
}

export function Tooltip({ content, children, delayMs = 200, className }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tooltipId = useId();

  function clearTimer(): void {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function scheduleOpen(): void {
    clearTimer();
    timerRef.current = setTimeout(() => setOpen(true), Math.max(0, delayMs));
  }

  function hide(): void {
    clearTimer();
    setOpen(false);
  }

  useEffect(() => {
    return () => clearTimer();
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: tooltip wrapper forwards hover/focus from its trigger child.
    <span
      className={cx("relative inline-flex", className)}
      aria-describedby={open ? tooltipId : undefined}
      onMouseEnter={scheduleOpen}
      onMouseLeave={hide}
      onFocus={scheduleOpen}
      onBlur={hide}
      onKeyDown={(event) => {
        if (event.key === "Escape") hide();
      }}
    >
      {children}
      {open ? (
        <span id={tooltipId} role="tooltip" className="mj-tooltip">
          {content}
        </span>
      ) : null}
    </span>
  );
}
