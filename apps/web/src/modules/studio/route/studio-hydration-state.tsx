"use client";

import type { ReactNode } from "react";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton } from "../../../components/ui";
import type { Locale } from "../../../lib/locale";
import type { HydrationResult } from "../runtime-bridge/hydrate-project";
import { getStudioCopy, type StudioCopy } from "../runtime-bridge/studio-copy";

type NonReadyHydrationState =
  | Exclude<HydrationResult, { kind: "ready" }>
  | { readonly kind: "loading" };

export interface StudioHydrationStateProps {
  readonly locale: Locale;
  readonly projectId: string | null;
  readonly state: NonReadyHydrationState;
  readonly onRetry: () => void;
}

const LINK_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-paper-raised px-4 text-sm font-semibold text-ink underline-offset-4 hover:bg-paper-deep focus-visible:outline-2 focus-visible:outline-focus";

function resolveHeading(state: NonReadyHydrationState, copy: StudioCopy): string {
  switch (state.kind) {
    case "loading":
      return copy.loadingProject;
    case "unauthenticated":
      return copy.signInTitle;
    case "forbidden":
      return copy.forbiddenTitle;
    case "not_found":
      return copy.notFoundTitle;
    case "corrupt":
      return copy.corruptTitle;
    case "offline":
      return copy.offlineTitle;
  }
}

function renderHydrationPanel(
  state: NonReadyHydrationState,
  copy: StudioCopy,
  locale: Locale,
  signInHref: string,
  onRetry: () => void,
): ReactNode {
  switch (state.kind) {
    case "loading":
      return (
        <div role="status" className="flex flex-col gap-3" data-testid="studio-loading">
          <p className="text-lg font-semibold text-ink">{copy.loadingProject}</p>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-12 w-2/3" />
        </div>
      );
    case "unauthenticated":
      return (
        <div data-testid="studio-unauthenticated">
          <EmptyState
            title={copy.signInTitle}
            description={copy.signInBody}
            action={
              <a className={LINK_CLASS} data-testid="studio-sign-in-link" href={signInHref}>
                {copy.signInAction}
              </a>
            }
          />
        </div>
      );
    case "forbidden":
      return (
        <div data-testid="studio-forbidden">
          <ErrorState
            title={copy.forbiddenTitle}
            description={copy.forbiddenBody}
            action={
              <a className={LINK_CLASS} href={`/${locale}/projects`}>
                {copy.backToProjects}
              </a>
            }
          />
        </div>
      );
    case "not_found":
      return (
        <div data-testid="studio-not-found" data-scope={state.scope}>
          <EmptyState
            title={copy.notFoundTitle}
            description={state.scope === "local" ? copy.localNotFoundBody : copy.cloudNotFoundBody}
            action={
              <a className={LINK_CLASS} data-testid="go-site" href={`/${locale}`}>
                {copy.backToSite}
              </a>
            }
          />
        </div>
      );
    case "corrupt":
      return (
        <div data-testid="studio-corrupt">
          <ErrorState
            title={copy.corruptTitle}
            description={copy.corruptBody}
            action={
              <a className={LINK_CLASS} href={`/${locale}/projects`}>
                {copy.backToProjects}
              </a>
            }
          />
        </div>
      );
    case "offline":
      return (
        <div data-testid="studio-offline">
          <OfflineState
            title={copy.offlineTitle}
            description={copy.offlineBody}
            action={
              <Button type="button" variant="primary" data-testid="studio-retry" onClick={onRetry}>
                {copy.retryAction}
              </Button>
            }
          />
        </div>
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
  return (
    <main
      data-surface="studio"
      data-document="studio"
      className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-12"
    >
      <h1 className="sr-only">{resolveHeading(state, copy)}</h1>
      {renderHydrationPanel(state, copy, locale, signInHref, onRetry)}
    </main>
  );
}
