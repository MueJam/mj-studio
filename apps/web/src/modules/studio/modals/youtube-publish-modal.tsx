"use client";

import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import { Field, Input } from "../../../components/ui/field";
import { Notice } from "../../../components/ui/notice";
import { useStudioCopy } from "../chrome/copy";

export interface YouTubePublishModalProps {
  readonly open: boolean;
  readonly projectTitle: string;
  readonly projectId: string;
  readonly onClose: () => void;
}

export default function YouTubePublishModal({
  open,
  projectTitle,
  projectId,
  onClose,
}: YouTubePublishModalProps) {
  const copy = useStudioCopy();
  const [title, setTitle] = useState(projectTitle);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={copy.modals.youtubeTitle}
      description={copy.modals.youtubeDesc}
      closeLabel={copy.chrome.close}
      footer={
        <Button type="button" variant="secondary" onClick={onClose}>
          {copy.chrome.close}
        </Button>
      }
    >
      <div className="flex flex-col gap-3" data-testid="youtube-publish-modal">
        <Notice tone="warning">{`${copy.modals.youtubeNote} (${projectId})`}</Notice>
        <Field label={copy.modals.youtubeTitleLabel}>
          <Input value={title} onChange={(event) => setTitle(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
