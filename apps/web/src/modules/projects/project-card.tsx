"use client";

import { ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { IconButton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { buildStudioHardHref } from "./project-id";
import type { WorkspaceProjectSummary } from "./projects-api";
import { formatProjectDate, type ProjectsCopy } from "./projects-copy";

export interface ProjectCardProps {
  readonly project: WorkspaceProjectSummary;
  readonly locale: Locale;
  readonly copy: ProjectsCopy;
  readonly onRename: (project: WorkspaceProjectSummary) => void;
  readonly onDelete: (project: WorkspaceProjectSummary) => void;
}

export function ProjectCard({ project, locale, copy, onRename, onDelete }: ProjectCardProps) {
  const detailHref = `/${locale}/projects/${encodeURIComponent(project.id)}`;
  const studioHref = buildStudioHardHref(locale, project.id);

  return (
    <li className="flex flex-col justify-between gap-4 border-2 border-border bg-paper-raised p-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <h2 className="m-0 line-clamp-2 text-h3 font-semibold text-ink">
            <Link
              href={detailHref}
              className="mj-focus-ring inline-flex min-h-11 items-center text-ink no-underline hover:text-iris"
            >
              {project.title || copy.untitled}
            </Link>
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            <IconButton
              type="button"
              label={copy.rename}
              icon={<Pencil aria-hidden="true" className="size-4" />}
              onClick={() => onRename(project)}
            />
            <IconButton
              type="button"
              label={copy.delete}
              icon={<Trash2 aria-hidden="true" className="size-4" />}
              onClick={() => onDelete(project)}
            />
          </div>
        </div>
        {project.description ? (
          <p className="m-0 line-clamp-2 text-small text-ink-muted">{project.description}</p>
        ) : null}
        {project.updatedAt ? (
          <p className="m-0 font-mono text-label text-ink-muted tabular-nums">
            {copy.updatedLabel}: {formatProjectDate(project.updatedAt, locale)}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={studioHref}
          data-hard-nav="studio"
          className="mj-focus-ring inline-flex min-h-11 flex-1 items-center justify-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
        >
          {copy.openInStudio}
          <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
        </a>
        <Link
          href={detailHref}
          className="mj-focus-ring inline-flex min-h-11 items-center justify-center border-2 border-border bg-paper px-3 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
        >
          {copy.openDetail}
        </Link>
      </div>
    </li>
  );
}
