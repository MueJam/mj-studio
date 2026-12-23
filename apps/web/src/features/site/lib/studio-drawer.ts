const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function getFocusableElements(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => element.getClientRects().length > 0,
  );
}

export function focusDrawer(panel: HTMLElement): void {
  const closeButton = panel.querySelector<HTMLElement>(".studio__drawer-close");
  (closeButton ?? panel).focus();
}

function trapTabKey(event: KeyboardEvent, panel: HTMLElement): void {
  const items = getFocusableElements(panel);
  if (items.length === 0) {
    event.preventDefault();
    panel.focus();
    return;
  }

  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return;
  const current = document.activeElement;
  const inside = current instanceof Node && panel.contains(current);
  if (event.shiftKey) {
    if (!inside || current === first) {
      event.preventDefault();
      last.focus();
    }
    return;
  }
  if (!inside || current === last) {
    event.preventDefault();
    first.focus();
  }
}

/** Escape closes the drawer; Tab cycles focus inside the open panel. */
export function handleDrawerKeyDown(
  event: KeyboardEvent,
  panel: HTMLElement,
  closeDrawer: () => void,
): void {
  if (event.key === "Escape") {
    event.preventDefault();
    closeDrawer();
    return;
  }
  if (event.key === "Tab") trapTabKey(event, panel);
}
