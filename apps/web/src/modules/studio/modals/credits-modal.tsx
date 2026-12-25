"use client";

import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import { Notice } from "../../../components/ui/notice";
import { useStudioCopy } from "../chrome/copy";

export interface CreditsModalProps {
  readonly open: boolean;
  readonly onNavigateBilling?: () => void;
  readonly onClose: () => void;
}

export default function CreditsModal({ open, onNavigateBilling, onClose }: CreditsModalProps) {
  const copy = useStudioCopy();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={copy.modals.creditsTitle}
      description={copy.modals.creditsDesc}
      closeLabel={copy.chrome.close}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {copy.chrome.close}
          </Button>
          {onNavigateBilling !== undefined ? (
            <Button type="button" variant="primary" onClick={onNavigateBilling}>
              {copy.modals.creditsPricingCta}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-3" data-testid="credits-modal">
        <Notice tone="info">{copy.modals.creditsNote}</Notice>
      </div>
    </Dialog>
  );
}
