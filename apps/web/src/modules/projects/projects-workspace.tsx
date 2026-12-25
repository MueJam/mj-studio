"use client";

import { Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  Notice,
  Skeleton,
} from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { ProjectCard } from "./project-card";
import { DeleteProjectDialog, ProjectFormDialog } from "./project-dialogs";
import {
  createWorkspaceProject,
  deleteWorkspaceProject,
  listWorkspaceProjects,
  updateWorkspaceProject,
  type WorkspaceProjectSummary,
} from "./projects-api";
import { getProjectsCopy } from "./projects-copy";

export interface ProjectsWorkspaceProps {
  readonly locale: Locale;
  readonly initialSignedIn: boolean;
}

type LoadState = "loading" | "ready" | "unauthenticated" | "error";

function ProjectsStatusBody(props: {
  readonly status: LoadState;
  readonly projects: readonly WorkspaceProjectSummary[];
  readonly filtered: readonly WorkspaceProjectSummary[];
  readonly locale: Locale;
  readonly copy: ReturnType<typeof getProjectsCopy>;
  readonly onRetry: () => void;
  readonly onOpenCreate: () => void;
  readonly onClearSearch: () => void;
  readonly onRename: (project: WorkspaceProjectSummary) => void;
  readonly onDelete: (project: WorkspaceProjectSummary) => void;
}) {
  const { status, projects, filtered, locale, copy } = props;
  if (status === "loading") {
    return (
      <output aria-label={copy.loadingLabel} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </output>
    );
  }
  if (status === "error") {
    return (
      <ErrorState
        title={copy.errorTitle}
        description={copy.errorBody}
        action={
          <Button type="button" variant="secondary" onClick={props.onRetry}>
            {copy.retry}
          </Button>
        }
      />
    );
  }
  if (projects.length === 0) {
    return (
      <EmptyState
        title={copy.emptyTitle}
        description={copy.emptyBody}
        action={
          <Button type="button" onClick={props.onOpenCreate}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.newProject}
          </Button>
        }
      />
    );
  }
  if (filtered.length === 0) {
    return (
      <EmptyState
        title={copy.noMatchesTitle}
        description={copy.noMatchesBody}
        action={
          <Button type="button" variant="secondary" onClick={props.onClearSearch}>
            {copy.clearSearch}
          </Button>
        }
      />
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {filtered.map((project) => (
        <ProjectCard
          key={project.id}
          project={project}
          locale={locale}
          copy={copy}
          onRename={props.onRename}
          onDelete={props.onDelete}
        />
      ))}
    </ul>
  );
}

export function ProjectsWorkspace({ locale, initialSignedIn }: ProjectsWorkspaceProps) {
  const copy = getProjectsCopy(locale);
  const [status, setStatus] = useState<LoadState>(initialSignedIn ? "loading" : "unauthenticated");
  const [projects, setProjects] = useState<readonly WorkspaceProjectSummary[]>([]);
  const [query, setQuery] = useState("");
  const [limitReached, setLimitReached] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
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

  async function handleCreate(input: { readonly title: string; readonly description: string }) {
    setBusy(true);
    setActionError(null);
    const res = await createWorkspaceProject(input);
    setBusy(false);
    if (res.kind === "ok") {
      setCreateOpen(false);
      setLimitReached(false);
      window.location.assign(`/${locale}/studio/${encodeURIComponent(res.project.id)}`);
      return;
    }
    if (res.kind === "limit_reached") {
      setCreateOpen(false);
      setLimitReached(true);
      return;
    }
    if (res.kind === "unauthenticated") {
      setStatus("unauthenticated");
      return;
    }
    setActionError(copy.errorBody);
  }

  async function handleRename(input: { readonly title: string; readonly description: string }) {
    if (renameTarget === null) return;
    setBusy(true);
    setActionError(null);
    const res = await updateWorkspaceProject(renameTarget.id, input);
    setBusy(false);
    if (res.kind === "ok") {
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      setRenameTarget(null);
      return;
    }
    if (res.kind === "unauthenticated") {
      setStatus("unauthenticated");
      return;
    }
    setActionError(copy.errorBody);
  }

  async function handleDelete(projectId: string) {
    setBusy(true);
    setActionError(null);
    const res = await deleteWorkspaceProject(projectId);
    setBusy(false);
    if (res.kind === "ok") {
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      setDeleteTarget(null);
      return;
    }
    if (res.kind === "unauthenticated") {
      setStatus("unauthenticated");
      return;
    }
    setActionError(copy.errorBody);
  }

  if (status === "unauthenticated") {
    return (
      <EmptyState
        title={copy.signedOutTitle}
        description={copy.signedOutBody}
        action={
          <a
            href={`/${locale}/sign-in`}
            className="inline-flex min-h-11 items-center justify-center border-2 border-border bg-iris px-5 text-body font-semibold text-on-iris hover:bg-iris-pressed"
          >
            {copy.signIn}
          </a>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {limitReached ? (
        <Notice
          tone="warning"
          title={copy.limitTitle}
          action={
            <a
              href={`/${locale}/pricing`}
              className="inline-flex min-h-11 items-center justify-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
            >
              {copy.upgradeAction}
            </a>
          }
        >
          {copy.limitBody}
        </Notice>
      ) : null}

      {actionError !== null ? <Notice tone="error">{actionError}</Notice> : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
          />
          <Input
            type="search"
            aria-label={copy.searchLabel}
            placeholder={copy.searchPlaceholder}
            value={query}
            className="ps-10"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="flex items-center gap-3">
          {status === "ready" ? (
            <Badge tone="info">{copy.countLabel(projects.length)}</Badge>
          ) : null}
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.newProject}
          </Button>
        </div>
      </div>

      <ProjectsStatusBody
        status={status}
        projects={projects}
        filtered={filtered}
        locale={locale}
        copy={copy}
        onRetry={() => void loadProjects()}
        onOpenCreate={() => setCreateOpen(true)}
        onClearSearch={() => setQuery("")}
        onRename={setRenameTarget}
        onDelete={setDeleteTarget}
      />

      <ProjectFormDialog
        key={createOpen ? "create-open" : "create-closed"}
        open={createOpen}
        mode="create"
        copy={copy}
        busy={busy}
        onOpenChange={setCreateOpen}
        onSubmit={(input) => void handleCreate(input)}
      />
      <ProjectFormDialog
        key={renameTarget ? `rename-${renameTarget.id}` : "rename-closed"}
        open={renameTarget !== null}
        mode="rename"
        initial={renameTarget}
        copy={copy}
        busy={busy}
        onOpenChange={(next) => {
          if (!next) setRenameTarget(null);
        }}
        onSubmit={(input) => void handleRename(input)}
      />
      <DeleteProjectDialog
        project={deleteTarget}
        copy={copy}
        busy={busy}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        onConfirm={(id) => void handleDelete(id)}
      />
    </div>
  );
}
