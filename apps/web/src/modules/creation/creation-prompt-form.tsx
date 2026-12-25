"use client";

import { ArrowLeft, ArrowUpRight, Send } from "lucide-react";
import Link from "next/link";
import { Button, Field, Input } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { buildStudioHardHref } from "../projects/project-id";
import type { CreationCopy } from "./creation-copy";

export function CreationHeaderBar({
  locale,
  projectId,
  copy,
}: {
  readonly locale: Locale;
  readonly projectId: string;
  readonly copy: CreationCopy;
}) {
  return (
    <>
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
    </>
  );
}

export function CreationPromptForm({
  copy,
  prompt,
  error,
  busy,
  onPromptChange,
  onSubmit,
}: {
  readonly copy: CreationCopy;
  readonly prompt: string;
  readonly error: string | null;
  readonly busy: boolean;
  readonly onPromptChange: (value: string) => void;
  readonly onSubmit: (event: React.FormEvent) => void;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5"
    >
      <Field label={copy.promptLabel} required error={error}>
        <Input
          value={prompt}
          maxLength={4000}
          placeholder={copy.promptPlaceholder}
          onChange={(event) => onPromptChange(event.target.value)}
        />
      </Field>
      <Button type="submit" disabled={busy} className="w-fit">
        <Send aria-hidden="true" className="size-4 rtl:-scale-x-100" />
        {busy ? copy.sending : copy.sendPrompt}
      </Button>
    </form>
  );
}
