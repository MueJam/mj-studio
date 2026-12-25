"use client";

import { ArrowLeft, ArrowUpRight, MessageSquareText } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, ErrorState, Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { SystemStateView } from "../auth/system-state-view";
import { buildStudioHardHref } from "./project-id";
import { ProjectSpecsStrip } from "./project-specs-strip";
import { getWorkspaceProject, type WorkspaceProjectSummary } from "./projects-api";
import { formatProjectDate, getProjectsCopy } from "./projects-copy";

type DetailState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly project: WorkspaceProjectSummary }
  | { readonly kind: "not_found" }
  | { readonly kind: "error" };

export function ProjectDetailView({
  locale,
  projectId,
}: {
  readonly locale: Locale;
  readonly projectId: string;
}) {
  const copy = getProjectsCopy(locale);
  const [state, setState] = useState<DetailState>({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    const res = await getWorkspaceProject(projectId);
    if (res.kind === "unauthenticated") return window.location.assign(`/${locale}/sign-in`);
    setState(
      res.kind === "ok"
        ? { kind: "ready", project: res.project }
        : { kind: res.kind === "not_found" ? "not_found" : "error" },
    );
  }, [locale, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === "loading") {
    return (
      <output aria-label={copy.loadingLabel} className="flex flex-col gap-4">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </output>
    );
  }
  if (state.kind === "not_found") {
    return <SystemStateView locale={locale} kind="not-found" testId="project-not-found" />;
  }
  if (state.kind === "error") {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.detailHeading}</h1>
        <ErrorState
          title={copy.errorTitle}
          description={copy.errorBody}
          action={
            <Button type="button" variant="secondary" onClick={() => void load()}>
              {copy.retry}
            </Button>
          }
        />
      </div>
    );
  }

  const { project } = state;
  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/${locale}/projects`}
        className="mj-focus-ring inline-flex min-h-11 w-fit items-center gap-2 text-small font-semibold text-ink-muted no-underline hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {copy.backToProjects}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4 border-2 border-border bg-paper-raised p-6">
        <div className="flex flex-col gap-2">
          <h1 className="m-0 text-h1 font-bold text-ink">{project.title || copy.untitled}</h1>
          {project.description ? (
            <p className="m-0 max-w-2xl text-body text-ink-muted">{project.description}</p>
          ) : null}
          {project.updatedAt ? (
            <p className="m-0 font-mono text-label text-ink-muted tabular-nums">
              {copy.updatedLabel}: {formatProjectDate(project.updatedAt, locale)}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/${locale}/projects/${encodeURIComponent(project.id)}/create`}
            className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-paper px-4 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
          >
            <MessageSquareText aria-hidden="true" className="size-4" />
            {copy.openCreationChat}
          </Link>
          <a
            href={buildStudioHardHref(locale, project.id)}
            data-hard-nav="studio"
            className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-iris px-5 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
          >
            {copy.openInStudio}
            <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
          </a>
        </div>
      </div>
      <ProjectSpecsStrip project={project} copy={copy} />
    </div>
  );
}
