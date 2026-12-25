"use client";

import { useState } from "react";
import { Button, Dialog, Field, Input } from "../../components/ui";
import type { WorkspaceProjectSummary } from "./projects-api";
import type { ProjectsCopy } from "./projects-copy";

export function ProjectFormDialog({
  open,
  mode,
  initial,
  copy,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly mode: "create" | "rename";
  readonly initial?: WorkspaceProjectSummary | null;
  readonly copy: ProjectsCopy;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: { readonly title: string; readonly description: string }) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length === 0) {
      setError(copy.titleRequired);
      return;
    }
    setError(null);
    onSubmit({ title: trimmed, description: description.trim() });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null);
        onOpenChange(next);
      }}
      title={mode === "create" ? copy.createDialogTitle : copy.renameDialogTitle}
      {...(mode === "create" ? { description: copy.createDialogDesc } : {})}
      closeLabel={copy.close}
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <Field label={copy.titleLabel} required error={error}>
          <Input
            value={title}
            maxLength={200}
            placeholder={copy.titlePlaceholder}
            onChange={(event) => {
              setTitle(event.target.value);
              if (error !== null) setError(null);
            }}
          />
        </Field>
        {mode === "create" ? (
          <Field label={copy.descriptionLabel}>
            <Input
              value={description}
              maxLength={2000}
              placeholder={copy.descriptionPlaceholder}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {copy.cancel}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy
              ? mode === "create"
                ? copy.creating
                : copy.saving
              : mode === "create"
                ? copy.create
                : copy.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function DeleteProjectDialog({
  project,
  copy,
  busy,
  onOpenChange,
  onConfirm,
}: {
  readonly project: WorkspaceProjectSummary | null;
  readonly copy: ProjectsCopy;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirm: (projectId: string) => void;
}) {
  return (
    <Dialog
      open={project !== null}
      onOpenChange={onOpenChange}
      title={copy.deleteDialogTitle}
      description={project ? copy.deleteDialogDesc(project.title) : ""}
      closeLabel={copy.close}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {copy.cancel}
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={busy || project === null}
            onClick={() => {
              if (project !== null) onConfirm(project.id);
            }}
          >
            {busy ? copy.deleting : copy.confirmDelete}
          </Button>
        </>
      }
    />
  );
}
