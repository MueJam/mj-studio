"use client";

import { Badge, Button, EmptyState, ErrorState, Notice, Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import type { WorkspaceProjectSummary } from "../projects/projects-api";
import { ToolPreviewAndActions } from "./tool-preview-and-actions";
import type { ToolJobRecord } from "./tools-api";
import { formatCredits, formatToolDate, type ToolsCopy } from "./tools-copy";

function badgeTone(status: ToolJobRecord["status"]): "info" | "success" | "error" {
  if (status === "succeeded") return "success";
  if (status === "failed") return "error";
  return "info";
}

export function ToolJobHistory(props: {
  readonly toolId: string;
  readonly locale: Locale;
  readonly copy: ToolsCopy;
  readonly status: "loading" | "ready" | "unavailable" | "error";
  readonly jobs: readonly ToolJobRecord[];
  readonly projects: readonly WorkspaceProjectSummary[];
  readonly busy: boolean;
  readonly attachingId: string | null;
  readonly onReload: () => void;
  readonly onAttach: (jobId: string, projectId: string) => void;
  readonly onRetry: (inputJson: Readonly<Record<string, unknown>>) => void;
  readonly onInvalidProject: () => void;
}) {
  const { copy, locale, status, jobs } = props;
  return (
    <section
      aria-label={copy.historyHeading}
      className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-h3 font-semibold text-ink">{copy.historyHeading}</h2>
        <p className="m-0 text-small text-ink-muted">{copy.historyLead}</p>
      </div>
      {status === "loading" ? (
        <output aria-label={copy.loadingLabel}>
          <Skeleton className="h-28 w-full" />
        </output>
      ) : null}
      {status === "unavailable" ? (
        <div data-testid="tools-unavailable">
          <Notice tone="info" title={copy.unavailableTitle}>
            {copy.unavailableBody}
          </Notice>
        </div>
      ) : null}
      {status === "error" ? (
        <ErrorState
          title={copy.genericErrorNotice}
          description={copy.historyLead}
          action={
            <Button type="button" variant="secondary" onClick={props.onReload}>
              {copy.retryAction}
            </Button>
          }
        />
      ) : null}
      {status === "ready" && jobs.length === 0 ? (
        <EmptyState title={copy.historyEmptyTitle} description={copy.historyEmptyBody} />
      ) : null}
      {status === "ready" && jobs.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {jobs.map((job) => (
            <li
              key={job.id}
              data-job-id={job.id}
              className="flex flex-col gap-3 border border-border bg-paper p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={badgeTone(job.status)}>{copy.statusLabels[job.status]}</Badge>
                  <span className="font-mono text-label text-ink-muted tabular-nums">
                    {formatCredits(job.actualCredits ?? job.estimatedCredits, locale, copy)}
                  </span>
                </div>
                <span className="font-mono text-label text-ink-muted tabular-nums">
                  {formatToolDate(job.createdAtMs, locale)}
                </span>
              </div>
              <ToolPreviewAndActions
                toolId={props.toolId}
                job={job}
                locale={locale}
                copy={copy}
                projects={props.projects}
                busy={props.busy}
                attaching={props.attachingId === job.id}
                onAttach={props.onAttach}
                onRetry={props.onRetry}
                onInvalidProject={props.onInvalidProject}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
