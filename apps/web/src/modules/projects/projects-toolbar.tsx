"use client";

import { LayoutTemplate, Plus, Search } from "lucide-react";
import Link from "next/link";
import { Badge, Input } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import type { ProjectsCopy } from "./projects-copy";

export function ProjectsToolbar({
  locale,
  copy,
  query,
  count,
  showCount,
  onQueryChange,
}: {
  readonly locale: Locale;
  readonly copy: ProjectsCopy;
  readonly query: string;
  readonly count: number;
  readonly showCount: boolean;
  readonly onQueryChange: (value: string) => void;
}) {
  return (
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
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {showCount ? <Badge tone="info">{copy.countLabel(count)}</Badge> : null}
        <Link
          href={`/${locale}/templates`}
          className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
        >
          <LayoutTemplate aria-hidden="true" className="size-4" />
          {copy.templatesLink}
        </Link>
        <Link
          href={`/${locale}/projects/new`}
          className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
        >
          <Plus aria-hidden="true" className="size-4" />
          {copy.newProject}
        </Link>
      </div>
    </div>
  );
}
