"use client";

import { Button } from "../../../components/ui/button";
import { Sheet } from "../../../components/ui/dialog";
import { EmptyState } from "../../../components/ui/state-messages";
import { useStudioCopy } from "../chrome/copy";

export interface DiffModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export default function DiffModal({ open, onClose }: DiffModalProps) {
  const copy = useStudioCopy();
  return (
    <Sheet
      open={open}
      side="inline-end"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={copy.modals.diffTitle}
      description={copy.modals.diffDesc}
      closeLabel={copy.chrome.close}
      footer={
        <Button type="button" variant="secondary" onClick={onClose}>
          {copy.chrome.close}
        </Button>
      }
    >
      <div data-testid="diff-drawer">
        <EmptyState title={copy.modals.diffTitle} description={copy.modals.diffEmpty} />
      </div>
    </Sheet>
  );
}
