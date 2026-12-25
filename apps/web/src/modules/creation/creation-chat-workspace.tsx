"use client";

import { ArrowLeft, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, ErrorState, Notice, Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { SystemStateView } from "../auth/system-state-view";
import { buildStudioHardHref } from "../projects/project-id";
import { ActiveJobCard } from "./active-job-card";
import { AssetTray } from "./asset-tray";
import { extractStoryboardScenes } from "./creation-chat-api";
import { getCreationCopy } from "./creation-copy";
import { CreationPromptForm } from "./creation-prompt-form";
import { StoryboardView } from "./storyboard-view";
import { useCreationChat } from "./use-creation-chat";

export function CreationChatWorkspace({
  locale,
  projectId,
}: {
  readonly locale: Locale;
  readonly projectId: string;
}) {
  const copy = getCreationCopy(locale);
  const chat = useCreationChat(locale, projectId, copy);
  const [prompt, setPrompt] = useState("");
  const [promptError, setPromptError] = useState<string | null>(null);

  if (chat.phase === "loading") {
    return (
      <output aria-label={copy.loadingLabel}>
        <Skeleton className="h-44 w-full" />
      </output>
    );
  }
  if (chat.phase === "missing") {
    return <SystemStateView locale={locale} kind="not-found" testId="creation-project-not-found" />;
  }
  if (chat.phase === "error") {
    return (
      <ErrorState
        title={copy.errorNotice}
        description={copy.lead}
        action={
          <Button type="button" variant="secondary" onClick={chat.reloadProject}>
            {copy.retry}
          </Button>
        }
      />
    );
  }

  const scenes = chat.activeJob ? extractStoryboardScenes(chat.activeJob) : [];
  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return setPromptError(copy.promptRequired);
    setPromptError(null);
    if (await chat.submitPrompt(trimmed)) setPrompt("");
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.heading}</h1>
        <p className="m-0 max-w-2xl text-lead text-ink-muted">{copy.lead}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/${locale}/projects/${encodeURIComponent(projectId)}`}
          className="mj-focus-ring inline-flex min-h-11 items-center gap-2 text-small font-semibold text-ink-muted no-underline hover:text-ink"
        >
          <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          {copy.backToProject}
        </Link>
        <a
          href={buildStudioHardHref(locale, projectId)}
          data-hard-nav="studio"
          className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
        >
          {copy.openInStudio}
          <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
        </a>
      </div>
      {chat.unavailable ? (
        <div data-testid="creation-unavailable">
          <Notice tone="info" title={copy.unavailableTitle}>
            {copy.unavailableBody}
          </Notice>
        </div>
      ) : null}
      {chat.notice ? (
        <Notice
          tone={chat.notice.tone}
          title={chat.notice.title}
          action={
            chat.notice.showPlans ? (
              <a
                href={`/${locale}/pricing`}
                className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
              >
                {copy.viewPlans}
              </a>
            ) : undefined
          }
        >
          {chat.notice.text}
        </Notice>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <CreationPromptForm
            copy={copy}
            prompt={prompt}
            error={promptError}
            busy={chat.busy}
            onPromptChange={(value) => {
              setPrompt(value);
              if (promptError) setPromptError(null);
            }}
            onSubmit={(event) => void handleSubmit(event)}
          />
          {chat.activeJob ? (
            <ActiveJobCard
              job={chat.activeJob}
              events={chat.events}
              copy={copy}
              busy={chat.busy}
              onControl={(action, instruction) => void chat.controlJob(action, instruction)}
              onCancel={() => void chat.cancelJob()}
              onRetry={() => void chat.retryJob()}
            />
          ) : null}
          <StoryboardView
            key={chat.activeJob?.id ?? "none"}
            locale={locale}
            projectId={projectId}
            scenes={scenes}
            copy={copy}
          />
        </div>
        <AssetTray assets={chat.assets} copy={copy} />
      </div>
    </div>
  );
}
