"use client";

import type { ToolDescriptor } from "@muejam/sdk";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Badge } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { TOOL_STATUS_BY_ID } from "./tool-schemas";
import { formatCredits, type ToolsCopy } from "./tools-copy";

export function VideoStudioCard({
  locale,
  copy,
}: {
  readonly locale: Locale;
  readonly copy: ToolsCopy;
}) {
  return (
    <section className="flex flex-col items-start gap-4 border-2 border-border bg-paper-raised p-6">
      <p className="m-0 max-w-2xl text-body text-ink">{copy.studioCardBody}</p>
      <a
        href={`/${locale}/studio`}
        data-hard-nav="studio"
        className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-iris px-5 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
      >
        {copy.openStudio}
        <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
      </a>
    </section>
  );
}

export function ToolCard({
  tool,
  locale,
  copy,
}: {
  readonly tool: ToolDescriptor;
  readonly locale: Locale;
  readonly copy: ToolsCopy;
}) {
  const isStudio = tool.id === "video-studio";
  const availability = TOOL_STATUS_BY_ID[tool.id];
  const title = locale === "ar" ? tool.labelAr : tool.labelEn;
  const description = locale === "ar" ? tool.descriptionAr : tool.descriptionEn;
  const href = isStudio ? `/${locale}/studio` : `/${locale}${tool.routePath}`;

  return (
    <li className="flex flex-col justify-between gap-4 border-2 border-border bg-paper-raised p-5">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={availability === "live" ? "success" : "warning"}>
            {availability === "live" ? copy.liveBadge : copy.betaBadge}
          </Badge>
          <Badge tone="info">{copy.categoryLabels[tool.category]}</Badge>
          <span className="ms-auto font-mono text-label text-ink-muted tabular-nums">
            {formatCredits(tool.estimatedCredits, locale, copy)}
          </span>
        </div>
        <h2 className="m-0 text-h3 font-semibold text-ink">{title}</h2>
        <p className="m-0 text-small text-ink-muted">{description}</p>
      </div>
      {isStudio ? (
        <a
          href={href}
          data-hard-nav="studio"
          className="mj-focus-ring inline-flex min-h-11 items-center justify-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
        >
          {copy.openStudio}
          <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
        </a>
      ) : (
        <Link
          href={href}
          className="mj-focus-ring inline-flex min-h-11 items-center justify-center gap-2 border-2 border-border bg-paper px-4 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
        >
          {copy.launchTool}
        </Link>
      )}
    </li>
  );
}
