"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState, Notice } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { ProjectActionDialogs } from "./project-action-dialogs";
import {
  deleteWorkspaceProject,
  listWorkspaceProjects,
  updateWorkspaceProject,
  type WorkspaceProjectSummary,
} from "./projects-api";
import { getProjectsCopy } from "./projects-copy";
import { type ProjectsLoadState, ProjectsStatusBody } from "./projects-status-body";
import { ProjectsToolbar } from "./projects-toolbar";
import { UsageSummaryStrip } from "./usage-summary-strip";

export interface ProjectsWorkspaceProps {
  readonly locale: Locale;
  readonly initialSignedIn: boolean;
}

export function ProjectsWorkspace({ locale, initialSignedIn }: ProjectsWorkspaceProps) {
  const copy = getProjectsCopy(locale);
  const [status, setStatus] = useState<ProjectsLoadState>(
    initialSignedIn ? "loading" : "unauthenticated",
  );
  const [projects, setProjects] = useState<readonly WorkspaceProjectSummary[]>([]);
  const [query, setQuery] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<WorkspaceProjectSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceProjectSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const loadProjects = useCallback(async () => {
    setStatus("loading");
    setActionError(null);
    const res = await listWorkspaceProjects();
    if (res.kind === "ok") {
      setProjects(res.projects);
      setStatus("ready");
      return;
    }
    setStatus(res.kind === "unauthenticated" ? "unauthenticated" : "error");
  }, []);

  useEffect(() => {
    if (!initialSignedIn) return;
    void loadProjects();
  }, [initialSignedIn, loadProjects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return projects;
    return projects.filter(
      (p) => p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
    );
  }, [projects, query]);

  async function handleRename(input: { readonly title: string; readonly description: string }) {
    if (renameTarget === null) return;
    setBusy(true);
    setActionError(null);
    const res = await updateWorkspaceProject(renameTarget.id, { title: input.title });
    setBusy(false);
    if (res.kind === "ok") {
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      setRenameTarget(null);
    } else if (res.kind === "unauthenticated") setStatus("unauthenticated");
    else setActionError(copy.errorBody);
  }

  async function handleDelete(projectId: string) {
    setBusy(true);
    setActionError(null);
    const res = await deleteWorkspaceProject(projectId);
    setBusy(false);
    if (res.kind === "ok") {
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      setDeleteTarget(null);
    } else if (res.kind === "unauthenticated") setStatus("unauthenticated");
    else setActionError(copy.errorBody);
  }

  if (status === "unauthenticated") {
    return (
      <EmptyState
        title={copy.signedOutTitle}
        description={copy.signedOutBody}
        action={
          <a
            href={`/${locale}/sign-in`}
            className="mj-focus-ring inline-flex min-h-11 items-center justify-center border-2 border-border bg-iris px-5 text-body font-semibold text-on-iris no-underline hover:bg-iris-pressed"
          >
            {copy.signIn}
          </a>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <UsageSummaryStrip locale={locale} copy={copy} />
      {actionError !== null ? <Notice tone="error">{actionError}</Notice> : null}
      <ProjectsToolbar
        locale={locale}
        copy={copy}
        query={query}
        count={projects.length}
        showCount={status === "ready"}
        onQueryChange={setQuery}
      />
      <ProjectsStatusBody
        status={status}
        projects={projects}
        filtered={filtered}
        locale={locale}
        copy={copy}
        onRetry={() => void loadProjects()}
        onClearSearch={() => setQuery("")}
        onRename={setRenameTarget}
        onDelete={setDeleteTarget}
      />
      <ProjectActionDialogs
        copy={copy}
        busy={busy}
        renameTarget={renameTarget}
        deleteTarget={deleteTarget}
        onClearRename={() => setRenameTarget(null)}
        onClearDelete={() => setDeleteTarget(null)}
        onRenameSubmit={(input) => void handleRename(input)}
        onDeleteConfirm={(id) => void handleDelete(id)}
      />
    </div>
  );
}
