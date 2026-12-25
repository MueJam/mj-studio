"use client";

import { Copy, Trash2 } from "lucide-react";
import Link from "next/link";
import { Badge, Button, IconButton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import type { ProjectsCopy } from "./projects-copy";
import type { TemplateRecord } from "./templates-api";

export function TemplateCard({
  template,
  locale,
  copy,
  busy,
  onDuplicate,
  onDelete,
}: {
  readonly template: TemplateRecord;
  readonly locale: Locale;
  readonly copy: ProjectsCopy;
  readonly busy: boolean;
  readonly onDuplicate: (template: TemplateRecord) => void;
  readonly onDelete: (template: TemplateRecord) => void;
}) {
  const fps =
    template.fpsNum > 0 && template.fpsDen > 0 ? Math.round(template.fpsNum / template.fpsDen) : 30;
  const wizardHref = `/${locale}/projects/new?template=${encodeURIComponent(template.id)}`;

  return (
    <li className="flex flex-col justify-between gap-4 border-2 border-border bg-paper-raised p-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <h2 className="m-0 line-clamp-2 text-h3 font-semibold text-ink">{template.name}</h2>
          <Badge tone="info">{copy.categoryLabels[template.category] ?? template.category}</Badge>
        </div>
        {template.description ? (
          <p className="m-0 line-clamp-2 text-small text-ink-muted">{template.description}</p>
        ) : null}
        <p className="m-0 font-mono text-label text-ink-muted tabular-nums">
          {template.widthPx}×{template.heightPx} · {fps} fps
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* Navigate directly to wizard; NewProjectWizard calls POST /api/templates/:id/use once. */}
        <Link
          href={wizardHref}
          className="mj-focus-ring inline-flex min-h-11 flex-1 items-center justify-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
        >
          {copy.useTemplateAction}
        </Link>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => onDuplicate(template)}
        >
          <Copy aria-hidden="true" className="size-4" />
          {copy.duplicateTemplateAction}
        </Button>
        {!template.isPublic ? (
          <IconButton
            type="button"
            label={copy.delete}
            disabled={busy}
            icon={<Trash2 aria-hidden="true" className="size-4" />}
            onClick={() => onDelete(template)}
          />
        ) : null}
      </div>
    </li>
  );
}
