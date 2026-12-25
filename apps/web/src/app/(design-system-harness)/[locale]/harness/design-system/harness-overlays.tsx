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

export function HarnessOverlays({ isArabic }: { readonly isArabic: boolean }) {
  const [toastOpen, setToastOpen] = useState(false);
  return (
    <section aria-labelledby="overlays-heading" className="flex flex-col gap-3">
      <h2 id="overlays-heading" className="text-h2 font-bold">
        {isArabic ? "الطبقات" : "Overlays"}
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <Dialog
          trigger="Open dialog"
          title="Dialog title"
          description="Dialog description"
          footer={
            <>
              <Button variant="secondary">Cancel</Button>
              <Button>Confirm</Button>
            </>
          }
        >
          Dialog body content.
        </Dialog>
        <Sheet trigger="Open sheet" title="Sheet title" side="inline-end">
          Sheet body content.
        </Sheet>
        <Sheet trigger="Bottom sheet" title="Bottom sheet" side="bottom">
          Bottom sheet content.
        </Sheet>
        <Menu
          trigger="Open menu"
          label="Actions"
          items={[
            { id: "rename", label: "Rename" },
            { id: "duplicate", label: "Duplicate" },
            { id: "grid", label: "Grid view", selected: true },
            { id: "delete", label: "Delete", destructive: true },
          ]}
        />
        <Tooltip content="Tooltip detail">
          <IconButton label="Tooltip target" icon={<Plus className="size-5" />} />
        </Tooltip>
        <Button variant="secondary" onClick={() => setToastOpen(true)}>
          Show toast
        </Button>
        <ToastRegion label="Notifications">
          {toastOpen ? (
            <Toast title="Saved" tone="success" onDismiss={() => setToastOpen(false)}>
              Changes are stored on this device.
            </Toast>
          ) : null}
        </ToastRegion>
      </div>
    </section>
  );
}
