"use client";

import { CircleAlert, Inbox, WifiOff } from "lucide-react";
import { Button, Skeleton } from "../../../components/ui";
import { TONE_CLASSES } from "../../../components/ui/styles";
import type { Locale } from "../../../lib/locale";
import { getStudioCopy, type StudioCopy } from "../runtime-bridge/studio-copy";
import { type NonReadyHydrationState, resolveHydrationCopyView } from "./studio-hydration-view";

export interface StudioHydrationStateProps {
  readonly locale: Locale;
  readonly projectId: string | null;
  readonly state: NonReadyHydrationState;
  readonly onRetry: () => void;
}

const LINK_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-paper-raised px-4 text-sm font-semibold text-ink underline-offset-4 hover:bg-paper-deep focus-visible:outline-2 focus-visible:outline-focus";

function renderStateAction(
  state: NonReadyHydrationState,
  copy: StudioCopy,
  locale: Locale,
  signInHref: string,
  onRetry: () => void,
) {
  switch (state.kind) {
    case "unauthenticated":
      return (
        <a className={LINK_CLASS} data-testid="studio-sign-in-link" href={signInHref}>
          {copy.signInAction}
        </a>
      );
    case "not_found":
      return (
        <a className={LINK_CLASS} data-testid="go-site" href={`/${locale}`}>
          {copy.backToSite}
        </a>
      );
    case "offline":
      return (
        <Button type="button" variant="primary" data-testid="studio-retry" onClick={onRetry}>
          {copy.retryAction}
        </Button>
      );
    default:
      return (
        <a className={LINK_CLASS} href={`/${locale}/projects`}>
          {copy.backToProjects}
        </a>
      );
  }
}

export function StudioHydrationState({
  locale,
  projectId,
  state,
  onRetry,
}: StudioHydrationStateProps) {
  const copy = getStudioCopy(locale);
  const nextPath = projectId !== null ? `/${locale}/studio/${projectId}` : `/${locale}/studio`;
  const signInHref = `/${locale}/sign-in?next=${encodeURIComponent(nextPath)}`;
  const view = resolveHydrationCopyView(state, copy);
  const Icon = view.tone === "error" ? CircleAlert : view.tone === "offline" ? WifiOff : Inbox;

  return (
    <main
      data-surface="studio"
      data-document="studio"
      className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-12"
    >
      {state.kind === "loading" ? (
        <div role="status" className="flex flex-col gap-3" data-testid={view.testId}>
          <h1 className="text-lg font-semibold text-ink">{view.title}</h1>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-12 w-2/3" />
        </div>
      ) : (
        <div
          role={view.role}
          data-testid={view.testId}
          data-scope={view.scope}
          className={`flex flex-col items-start gap-3 border-2 p-5 text-start ${TONE_CLASSES[view.tone]}`}
        >
          <Icon aria-hidden="true" className="size-6 shrink-0" />
          <div className="flex flex-col gap-1">
            <h1 className="text-h3 font-semibold">{view.title}</h1>
            <p className="max-w-prose text-body">{view.description}</p>
          </div>
          <div className="pt-1">{renderStateAction(state, copy, locale, signInHref, onRetry)}</div>
        </div>
      )}
    </main>
  );
}
