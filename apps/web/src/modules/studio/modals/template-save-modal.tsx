"use client";

import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import { Field, Input } from "../../../components/ui/field";
import { Notice } from "../../../components/ui/notice";
import { useStudioCopy } from "../chrome/copy";

export interface TemplateSaveModalProps {
  readonly open: boolean;
  readonly projectTitle: string;
  readonly onAnnounce: (message: string) => void;
  readonly onClose: () => void;
}

export default function TemplateSaveModal({ open, projectTitle, onClose }: TemplateSaveModalProps) {
  const copy = useStudioCopy();
  const [name, setName] = useState(projectTitle);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={copy.modals.templateTitle}
      description={copy.modals.templateDesc}
      closeLabel={copy.chrome.close}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {copy.chrome.close}
          </Button>
          <Button type="button" variant="primary" disabled>
            {copy.modals.templateSaveBtn}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3" data-testid="template-save-modal">
        <Notice tone="warning">{copy.modals.templateNote}</Notice>
        <Field label={copy.modals.templateNameLabel}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
