import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from "react";

export interface ModalShellProps {
  readonly title: string;
  readonly description?: string;
  readonly testId: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([tabindex="-1"])',
  'a[href]:not([tabindex="-1"])',
  'input:not([disabled]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

function trapTabFocus(dialog: HTMLElement, event: KeyboardEvent<HTMLDivElement>): void {
  const focusables = getFocusableElements(dialog);
  if (focusables.length === 0) {
    event.preventDefault();
    dialog.focus();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const current = document.activeElement;
  if (event.shiftKey && (current === first || current === dialog)) {
    event.preventDefault();
    last?.focus();
    return;
  }
  if (!event.shiftKey && current === last) {
    event.preventDefault();
    first?.focus();
  }
}

export function ModalShell(p: ModalShellProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement ? active : null;
    const dialog = dialogRef.current;
    if (dialog !== null) {
      const focusables = getFocusableElements(dialog);
      (focusables[0] ?? dialog).focus();
    }
    return () => {
      openerRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    const handleGlobalKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        p.onClose();
      }
    };
    window.addEventListener("keydown", handleGlobalKey, true);
    return () => window.removeEventListener("keydown", handleGlobalKey, true);
  }, [p.onClose]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || dialogRef.current === null) return;
    trapTabFocus(dialogRef.current, event);
  };

  return (
    <div className="studio-modal-backdrop" data-testid={`${p.testId}-backdrop`}>
      <button
        type="button"
        className="studio-modal-scrim"
        aria-label="Close dialog"
        tabIndex={-1}
        onClick={p.onClose}
      />
      <div
        ref={dialogRef}
        className="studio-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        {...(p.description !== undefined ? { "aria-describedby": descId } : {})}
        tabIndex={-1}
        data-testid={p.testId}
        onKeyDown={handleKeyDown}
      >
        <div className="studio-modal__header">
          <div className="studio-modal__titles">
            <h2 id={titleId} className="studio-modal__title">
              {p.title}
            </h2>
            {p.description !== undefined ? (
              <p id={descId} className="studio-modal__desc">
                {p.description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="studio-modal__close"
            aria-label="Close dialog"
            data-testid={`${p.testId}-close`}
            onClick={p.onClose}
          >
            Close
          </button>
        </div>
        <div className="studio-modal__body">{p.children}</div>
      </div>
    </div>
  );
}
