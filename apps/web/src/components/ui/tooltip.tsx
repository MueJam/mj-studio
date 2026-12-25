"use client";

import {
  cloneElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cx } from "../../lib/cx";

export interface TooltipProps {
  readonly content: ReactNode;
  readonly children: ReactNode;
  readonly delayMs?: number;
  readonly className?: string;
}

interface DescribedElementProps {
  readonly "aria-describedby"?: string;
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const childIsElement =
    isValidElement<DescribedElementProps>(children) && children.type !== Fragment;
  const existingDescription = childIsElement ? children.props["aria-describedby"] : undefined;
  const describedBy = [existingDescription, open ? tooltipId : undefined].filter(Boolean).join(" ");
  const trigger = childIsElement ? (
    cloneElement(children as ReactElement<DescribedElementProps>, {
      "aria-describedby": describedBy.length > 0 ? describedBy : undefined,
    })
  ) : (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: non-element tooltip children need a keyboard-focusable fallback trigger.
    <span tabIndex={0} aria-describedby={describedBy.length > 0 ? describedBy : undefined}>
      {children}
    </span>
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: tooltip wrapper forwards hover/focus from its trigger child.
    <span
      className={cx("mj-popover relative inline-flex", className)}
      onMouseEnter={scheduleOpen}
      onMouseLeave={hide}
      onFocus={() => {
        clearTimer();
        setOpen(true);
      }}
      onBlur={hide}
      onKeyDown={(event) => {
        if (event.key === "Escape") hide();
      }}
    >
      {trigger}
      {open ? (
        <span id={tooltipId} role="tooltip" className="mj-tooltip">
          {content}
        </span>
      ) : null}
    </span>
  );
}
