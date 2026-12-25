"use client";

import { X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cx } from "../../lib/cx";
import { Button } from "./button";

export type SheetSide = "inline-start" | "inline-end" | "bottom";

export interface DialogProps {
  readonly trigger?: ReactNode;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly closeLabel?: string;
  readonly className?: string;
}

interface ModalDialogProps extends DialogProps {
  readonly variant: "dialog" | "sheet";
  readonly side?: SheetSide;
}

function focusableElements(dialog: HTMLDialogElement): HTMLElement[] {
  return [
    ...dialog.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((element) => !element.hasAttribute("disabled") && element.getClientRects().length > 0);
}

function trapDialogFocus(event: KeyboardEvent<HTMLDialogElement>, close: () => void): void {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
    return;
  }
  if (event.key !== "Tab") return;
  const dialog = event.currentTarget;
  const focusable = focusableElements(dialog);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (first === undefined || last === undefined) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  const shouldWrapBack = event.shiftKey && (active === first || !dialog.contains(active));
  const shouldWrapForward = !event.shiftKey && (active === last || !dialog.contains(active));
  if (shouldWrapBack) {
    event.preventDefault();
    last.focus();
  } else if (shouldWrapForward) {
    event.preventDefault();
    first.focus();
  }
}

function ModalDialog({
  variant,
  side = "inline-end",
  trigger,
  title,
  description,
  children,
  footer,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  closeLabel = "Close",
  className,
}: ModalDialogProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? internalOpen;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  function setOpen(next: boolean): void {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  const sheet = variant === "sheet";

  return (
    <>
      {trigger !== undefined ? (
        <Button
          type="button"
          variant="secondary"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          {trigger}
        </Button>
      ) : null}
      <dialog
        ref={dialogRef}
        className={cx(sheet ? "mj-sheet" : "mj-dialog", className)}
        data-side={sheet ? side : undefined}
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClose={() => {
          if (open) setOpen(false);
        }}
        onKeyDown={(event) => trapDialogFocus(event, () => setOpen(false))}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <div className={sheet ? "flex h-full flex-col" : "flex max-h-[85dvh] flex-col"}>
          <header className="flex items-start justify-between gap-3 border-b-2 border-border-subtle p-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id={titleId} className="text-h3 font-semibold text-ink">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="text-small text-ink-muted">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              aria-label={closeLabel}
              className="mj-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center border-2 border-border bg-paper-raised text-ink hover:bg-paper-deep"
              onClick={() => setOpen(false)}
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </header>
          <div className="flex-1 overflow-auto p-4 text-body text-ink">{children}</div>
          {footer ? (
            <footer className="flex flex-wrap justify-end gap-2 border-t-2 border-border-subtle p-4">
              {footer}
            </footer>
          ) : null}
        </div>
      </dialog>
    </>
  );
}

export function Dialog(props: DialogProps) {
  return <ModalDialog {...props} variant="dialog" />;
}

export interface SheetProps extends DialogProps {
  readonly side?: SheetSide;
}

export function Sheet({ side = "inline-end", ...props }: SheetProps) {
  return <ModalDialog {...props} variant="sheet" side={side} />;
}
