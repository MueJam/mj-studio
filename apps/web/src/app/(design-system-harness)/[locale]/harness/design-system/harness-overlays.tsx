"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import {
  Button,
  Dialog,
  IconButton,
  Menu,
  Sheet,
  Toast,
  ToastRegion,
  Tooltip,
} from "../../../../../components/ui";
import type { HarnessCopy } from "./harness-copy";

export function HarnessOverlays({ copy }: { readonly copy: HarnessCopy }) {
  const [toastOpen, setToastOpen] = useState(false);
  const overlays = copy.overlays;
  return (
    <section aria-labelledby="overlays-heading" className="flex flex-col gap-3">
      <h2 id="overlays-heading" className="text-h2 font-bold">
        {overlays.heading}
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <Dialog
          trigger={overlays.openDialog}
          title={overlays.dialogTitle}
          description={overlays.dialogDescription}
          closeLabel={overlays.close}
          footer={
            <>
              <Button variant="secondary">{overlays.cancel}</Button>
              <Button>{overlays.confirm}</Button>
            </>
          }
        >
          {overlays.dialogBody}
        </Dialog>
        <Sheet
          trigger={overlays.openSheet}
          title={overlays.sheetTitle}
          closeLabel={overlays.close}
          side="inline-end"
        >
          {overlays.sheetBody}
        </Sheet>
        <Sheet
          trigger={overlays.bottomSheet}
          title={overlays.bottomSheetTitle}
          closeLabel={overlays.close}
          side="bottom"
        >
          {overlays.bottomSheetBody}
        </Sheet>
        <Menu
          trigger={overlays.openMenu}
          label={overlays.menuLabel}
          items={[
            { id: "rename", label: overlays.rename },
            { id: "duplicate", label: overlays.duplicate },
            { id: "grid", label: overlays.gridView, selected: true },
            { id: "delete", label: overlays.delete, destructive: true },
          ]}
        />
        <Tooltip content={overlays.tooltipDetail}>
          <IconButton label={overlays.tooltipTarget} icon={<Plus className="size-5" />} />
        </Tooltip>
        <Button variant="secondary" onClick={() => setToastOpen(true)}>
          {overlays.showToast}
        </Button>
        <ToastRegion label={overlays.notifications}>
          {toastOpen ? (
            <Toast
              title={overlays.saved}
              tone="success"
              dismissLabel={overlays.dismiss}
              onDismiss={() => setToastOpen(false)}
            >
              {overlays.savedBody}
            </Toast>
          ) : null}
        </ToastRegion>
      </div>
    </section>
  );
}
