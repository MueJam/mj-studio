"use client";

import { ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { IconButton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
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
  return (
    <li className="flex flex-col justify-between gap-4 border-2 border-border bg-paper-raised p-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <h2 className="line-clamp-2 text-h3 font-semibold text-ink">
            {project.title || copy.untitled}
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
          <p className="line-clamp-2 text-small text-ink-muted">{project.description}</p>
        ) : null}
        {project.updatedAt ? (
          <p className="font-mono text-label text-ink-muted tabular-nums">
            {copy.updatedLabel}: {formatProjectDate(project.updatedAt, locale)}
          </p>
        ) : null}
      </div>
      <a
        href={`/${locale}/studio/${encodeURIComponent(project.id)}`}
        className="inline-flex min-h-11 items-center justify-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {copy.openInStudio}
        <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
      </a>
    </li>
  );
}
