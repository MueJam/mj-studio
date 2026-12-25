"use client";

import type { ToolDescriptor } from "@muejam/sdk";
import { Play, X } from "lucide-react";
import dynamic from "next/dynamic";
import { Badge, Button, Notice, Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { VideoStudioCard } from "./tool-card";
import { ToolJobHistory } from "./tool-job-history";
import { TOOL_FIELD_SCHEMAS } from "./tool-schemas";
import { ToolWorkspaceFields } from "./tool-workspace-fields";
import { formatCredits, getToolsCopy, type ToolsCopy } from "./tools-copy";
import { useToolHistory } from "./use-tool-history";
import { useToolRunner } from "./use-tool-runner";

const LazyStockSearchPanel = dynamic(
  () => import("./stock-search-panel").then((m) => m.StockSearchPanel),
  { ssr: false, loading: () => <Skeleton className="h-44 w-full" /> },
);

function CloudToolSection({
  tool,
  locale,
  copy,
}: {
  readonly tool: ToolDescriptor;
  readonly locale: Locale;
  readonly copy: ToolsCopy;
}) {
  const history = useToolHistory(tool.id, locale);
  const runner = useToolRunner(tool, locale, copy, history.prependJob, () => {
    void history.hydrate();
  });

  async function handleAttach(jobId: string, projectId: string) {
    const res = await history.attachProject(jobId, projectId);
    if (res.kind === "cancelled" || res.kind === "unauthenticated") return;
    if (res.kind === "ok") runner.setNotice({ tone: "success", text: copy.attachedNotice });
    else if (res.kind === "invalid_input") {
      runner.setNotice({ tone: "warning", text: copy.invalidProjectIdNotice });
    } else if (res.kind === "unavailable") {
      runner.setNotice({ tone: "info", title: copy.unavailableTitle, text: copy.unavailableBody });
    } else runner.setNotice({ tone: "error", text: copy.genericErrorNotice });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <Badge tone="info">{formatCredits(runner.estimate, locale, copy)}</Badge>
      </div>
      {runner.notice ? (
        <Notice
          tone={runner.notice.tone}
          title={runner.notice.title}
          action={
            runner.notice.showPlans ? (
              <a
                href={`/${locale}/pricing`}
                className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
              >
                {copy.viewPlans}
              </a>
            ) : undefined
          }
        >
          {runner.notice.text}
        </Notice>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void runner.submitRun();
        }}
        className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-5"
      >
        <ToolWorkspaceFields
          fields={TOOL_FIELD_SCHEMAS[tool.id]}
          values={runner.values}
          errors={runner.errors}
          locale={locale}
          copy={copy}
          onChange={runner.setField}
        />
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            type="button"
            variant="secondary"
            disabled={runner.estimating || runner.running}
            onClick={() => void runner.estimateCredits()}
          >
            {runner.estimating ? copy.estimating : copy.estimateAction}
          </Button>
          <Button type="submit" disabled={runner.running}>
            <Play aria-hidden="true" className="size-4" />
            {runner.running ? copy.running : copy.runAction}
          </Button>
          {runner.running ? (
            <Button type="button" variant="danger" onClick={runner.cancelRun}>
              <X aria-hidden="true" className="size-4" />
              {copy.cancelAction}
            </Button>
          ) : null}
        </div>
      </form>
      {tool.id === "stock-sfx" ? <LazyStockSearchPanel locale={locale} /> : null}
      <ToolJobHistory
        toolId={tool.id}
        locale={locale}
        copy={copy}
        status={history.status}
        jobs={history.jobs}
        projects={history.projects}
        busy={runner.running}
        attachingId={history.attachingId}
        onReload={() => void history.hydrate()}
        onAttach={(jobId, projectId) => void handleAttach(jobId, projectId)}
        onRetry={(inputJson) => void runner.retryJob(inputJson)}
        onInvalidProject={() =>
          runner.setNotice({ tone: "warning", text: copy.invalidProjectIdNotice })
        }
      />
    </div>
  );
}

export function ToolWorkspaceView({
  tool,
  locale,
}: {
  readonly tool: ToolDescriptor;
  readonly locale: Locale;
}) {
  const copy = getToolsCopy(locale);
  return tool.id === "video-studio" ? (
    <VideoStudioCard locale={locale} copy={copy} />
  ) : (
    <CloudToolSection tool={tool} locale={locale} copy={copy} />
  );
}
