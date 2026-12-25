"use client";

import { DeleteProjectDialog, ProjectFormDialog } from "./project-dialogs";
import type { WorkspaceProjectSummary } from "./projects-api";
import type { ProjectsCopy } from "./projects-copy";

export function ProjectActionDialogs({
  copy,
  busy,
  renameTarget,
  deleteTarget,
  onClearRename,
  onClearDelete,
  onRenameSubmit,
  onDeleteConfirm,
}: {
  readonly copy: ProjectsCopy;
  readonly busy: boolean;
  readonly renameTarget: WorkspaceProjectSummary | null;
  readonly deleteTarget: WorkspaceProjectSummary | null;
  readonly onClearRename: () => void;
  readonly onClearDelete: () => void;
  readonly onRenameSubmit: (input: {
    readonly title: string;
    readonly description: string;
  }) => void;
  readonly onDeleteConfirm: (id: string) => void;
}) {
  return (
    <>
      {renameTarget !== null ? (
        <ProjectFormDialog
          key={`rename-${renameTarget.id}`}
          open
          mode="rename"
          initial={renameTarget}
          copy={copy}
          busy={busy}
          onOpenChange={(next) => {
            if (!next) onClearRename();
          }}
          onSubmit={onRenameSubmit}
        />
      ) : null}
      {deleteTarget !== null ? (
        <DeleteProjectDialog
          project={deleteTarget}
          copy={copy}
          busy={busy}
          onOpenChange={(next) => {
            if (!next) onClearDelete();
          }}
          onConfirm={onDeleteConfirm}
        />
      ) : null}
    </>
  );
}
