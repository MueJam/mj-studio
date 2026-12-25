import { type RefObject, useEffect } from "react";
import { lockDocumentScroll, unlockDocumentScroll } from "./scroll-lock";

export function useDialogLifecycle(
  dialogRef: RefObject<HTMLDialogElement | null>,
  open: boolean,
): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [dialogRef, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [dialogRef]);

  useEffect(() => {
    if (!open) return;
    lockDocumentScroll();
    return unlockDocumentScroll;
  }, [open]);
}
