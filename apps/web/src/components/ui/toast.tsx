"use client";

import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cx } from "../../lib/cx";
import { TONE_CLASSES, type Tone } from "./styles";

export interface ToastProps {
  readonly tone?: Exclude<Tone, "offline">;
  readonly title: ReactNode;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
  readonly dismissLabel: string;
  readonly open?: boolean;
  readonly onDismiss?: () => void;
  readonly autoDismissMs?: number;
  readonly className?: string;
}

const TOAST_ICONS = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
} as const;

export function Toast({
  tone = "info",
  title,
  children,
  action,
  dismissLabel,
  open: controlledOpen,
  onDismiss,
  autoDismissMs,
  className,
}: ToastProps) {
  const [internalOpen, setInternalOpen] = useState(true);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const open = controlledOpen ?? internalOpen;
  const Icon = TOAST_ICONS[tone];

  useEffect(() => {
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);

  function dismiss(): void {
    if (controlledOpen === undefined) setInternalOpen(false);
    onDismiss?.();
  }

  function dismissFromButton(): void {
    const restore = restoreFocusRef.current;
    dismiss();
    if (restore !== null && document.contains(restore)) {
      queueMicrotask(() => restore.focus());
    }
  }

  useEffect(() => {
    if (!open || autoDismissMs === undefined || autoDismissMs <= 0) return;
    const timer = setTimeout(() => dismiss(), autoDismissMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoDismissMs]);

  if (!open) return null;

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      className={cx("mj-toast flex items-start gap-3 border-2 p-3", TONE_CLASSES[tone], className)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1 text-start">
        <p className="text-small font-semibold">{title}</p>
        {children ? <div className="mt-1 text-small">{children}</div> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          aria-label={dismissLabel}
          className="mj-focus-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center border-2 border-current bg-transparent"
          onClick={dismissFromButton}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

export interface ToastRegionProps {
  readonly label: string;
  readonly children: ReactNode;
  readonly className?: string;
}

export function ToastRegion({ label, children, className }: ToastRegionProps) {
  return (
    <section aria-label={label} className={cx("mj-toast-region", className)}>
      {children}
    </section>
  );
}
