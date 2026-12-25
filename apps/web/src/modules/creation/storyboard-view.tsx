"use client";

import { ArrowUpRight, Check } from "lucide-react";
import { useState } from "react";
import { Button, Notice } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { buildStudioHardHref } from "../projects/project-id";
import type { StoryboardScene } from "./creation-chat-api";
import type { CreationCopy } from "./creation-copy";

export function StoryboardView({
  locale,
  projectId,
  scenes,
  copy,
}: {
  readonly locale: Locale;
  readonly projectId: string;
  readonly scenes: readonly StoryboardScene[];
  readonly copy: CreationCopy;
}) {
  const [approved, setApproved] = useState(false);
  if (scenes.length === 0) return null;

  return (
    <section
      aria-label={copy.storyboardHeading}
      className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-h3 font-semibold text-ink">{copy.storyboardHeading}</h2>
        {!approved ? (
          <Button type="button" onClick={() => setApproved(true)}>
            <Check aria-hidden="true" className="size-4" />
            {copy.approveStoryboard}
          </Button>
        ) : (
          <a
            href={buildStudioHardHref(locale, projectId)}
            data-hard-nav="studio"
            className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
          >
            {copy.openInStudio}
            <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
          </a>
        )}
      </div>
      {approved ? <Notice tone="success">{copy.storyboardApproved}</Notice> : null}
      <ol className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {scenes.map((scene, index) => (
          <li key={scene.sceneId} className="flex flex-col gap-1 border border-border bg-paper p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-ink">
                {index + 1}. {scene.title}
              </span>
              <span className="font-mono text-label text-ink-muted tabular-nums">
                {scene.durationSec}s
              </span>
            </div>
            {scene.narration ? (
              <p className="m-0 text-small text-ink-muted">{scene.narration}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
