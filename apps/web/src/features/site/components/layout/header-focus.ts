import type { KeyboardEvent } from "react";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusableIn(dialog: HTMLDialogElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) => element.getClientRects().length > 0,
  );
}

export function wrapFocus(
  event: KeyboardEvent<HTMLDialogElement>,
  items: HTMLElement[],
  shiftKey: boolean,
): void {
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return;
  const dialog = event.currentTarget;
  const active = document.activeElement;
  const inside = dialog.contains(active);
  if (shiftKey && (!inside || active === first)) {
    event.preventDefault();
    last.focus();
    return;
  }
  if (!shiftKey && (!inside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

export function trapFocus(event: KeyboardEvent<HTMLDialogElement>): void {
  if (event.key !== "Tab" || !event.currentTarget.open) return;
  const focusable = focusableIn(event.currentTarget);
  if (focusable.length > 0) wrapFocus(event, focusable, event.shiftKey);
}
