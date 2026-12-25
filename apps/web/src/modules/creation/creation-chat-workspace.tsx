"use client";

import { useState } from "react";
import { Button, ErrorState, Notice, Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { SystemStateView } from "../auth/system-state-view";
import { ActiveJobCard } from "./active-job-card";
import { AssetTray } from "./asset-tray";
import { extractStoryboardScenes } from "./creation-chat-api";
import { getCreationCopy } from "./creation-copy";
import { CreationHeaderBar, CreationPromptForm } from "./creation-prompt-form";
import { StoryboardView } from "./storyboard-view";
import { type CreationNoticeState, useCreationChat } from "./use-creation-chat";

function CreationNoticeBanner({
  locale,
  notice,
  viewPlans,
}: {
  readonly locale: Locale;
  readonly notice: CreationNoticeState;
  readonly viewPlans: string;
}) {
  return (
    <Notice
      tone={notice.tone}
      title={notice.title}
      action={
        notice.showPlans ? (
          <a
            href={`/${locale}/pricing`}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
          >
            {viewPlans}
          </a>
        ) : undefined
      }
    >
      {notice.text}
    </Notice>
  );
}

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
      <div className="flex flex-col gap-4">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.heading}</h1>
        <ErrorState
          title={copy.errorNotice}
          description={copy.lead}
          action={
            <Button type="button" variant="secondary" onClick={chat.reloadProject}>
              {copy.retry}
            </Button>
          }
        />
      </div>
    );
  }

  const job = chat.activeJob;
  const isTerminal =
    job?.status === "completed" || job?.status === "failed" || job?.status === "cancelled";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return setPromptError(copy.promptRequired);
    setPromptError(null);
    if (await chat.submitPrompt(trimmed)) setPrompt("");
  }

  return (
    <div className="flex flex-col gap-6">
      <CreationHeaderBar locale={locale} projectId={projectId} copy={copy} />
      {chat.unavailable ? (
        <div data-testid="creation-unavailable">
          <Notice tone="info" title={copy.unavailableTitle}>
            {copy.unavailableBody}
          </Notice>
        </div>
      ) : null}
      {chat.notice ? (
        <CreationNoticeBanner locale={locale} notice={chat.notice} viewPlans={copy.viewPlans} />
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
          {job ? (
            <ActiveJobCard
              job={job}
              events={chat.events}
              copy={copy}
              busy={chat.busy}
              onControl={(action, instruction) => void chat.controlJob(action, instruction)}
              onCancel={() => void chat.cancelJob()}
              onRetry={() => void chat.retryJob()}
            />
          ) : null}
          <StoryboardView
            key={job?.id ?? "none"}
            locale={locale}
            projectId={projectId}
            scenes={job ? extractStoryboardScenes(job) : []}
            copy={copy}
            busy={chat.busy}
            isTerminal={isTerminal}
            onApprove={() => chat.controlJob("steer", "approve_storyboard")}
            onRevise={() => chat.controlJob("steer", "revise_storyboard")}
          />
        </div>
        <AssetTray assets={chat.assets} copy={copy} />
      </div>
    </div>
  );
}
