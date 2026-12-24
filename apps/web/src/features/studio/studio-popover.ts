import { type RefObject, useEffect } from "react";

/** Close a non-modal popover on outside pointerdown or Escape. */
export function useDismissPopover(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
  ignoreRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target === null) return;
      if (ref.current?.contains(target) === true) return;
      if (ignoreRef?.current?.contains(target) === true) return;
      onClose();
    };
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [ignoreRef, onClose, open, ref]);
}

/** Close a drawer on Escape and restore body scrolling after it closes. */
export function useEscapeClose(open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, open]);
}
