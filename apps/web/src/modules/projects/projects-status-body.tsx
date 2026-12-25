"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { Button, EmptyState, ErrorState, Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { ProjectCard } from "./project-card";
import type { WorkspaceProjectSummary } from "./projects-api";
import type { ProjectsCopy } from "./projects-copy";

export type ProjectsLoadState = "loading" | "ready" | "unauthenticated" | "error";

export function ProjectsStatusBody(props: {
  readonly status: ProjectsLoadState;
  readonly projects: readonly WorkspaceProjectSummary[];
  readonly filtered: readonly WorkspaceProjectSummary[];
  readonly locale: Locale;
  readonly copy: ProjectsCopy;
  readonly onRetry: () => void;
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
          <Link
            href={`/${locale}/projects/new`}
            className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-iris px-5 text-small font-semibold text-on-iris hover:bg-iris-pressed"
          >
            <Plus aria-hidden="true" className="size-4" />
            {copy.newProject}
          </Link>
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
    <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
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
