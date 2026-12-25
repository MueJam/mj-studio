import type { KeyboardEvent } from "react";

function focusableElements(dialog: HTMLDialogElement): HTMLElement[] {
  return [
    ...dialog.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((element) => !element.hasAttribute("disabled") && element.getClientRects().length > 0);
}

export function trapDialogFocus(event: KeyboardEvent<HTMLDialogElement>, close: () => void): void {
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
