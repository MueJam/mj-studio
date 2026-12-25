"use client";

import { Button, Dialog, EmptyState, ErrorState, Notice, Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import type { ProjectsCopy } from "./projects-copy";
import { TemplateCard } from "./template-card";
import type { TemplateRecord } from "./templates-api";

export type TemplatesLoadState = "loading" | "ready" | "unavailable" | "error";

export function TemplatesStatusBody(props: {
  readonly state: TemplatesLoadState;
  readonly templates: readonly TemplateRecord[];
  readonly locale: Locale;
  readonly copy: ProjectsCopy;
  readonly busy: boolean;
  readonly onRetry: () => void;
  readonly onDuplicate: (template: TemplateRecord) => void;
  readonly onDelete: (template: TemplateRecord) => void;
}) {
  const { state, templates, locale, copy, busy } = props;
  if (state === "loading") {
    return (
      <output aria-label={copy.loadingLabel} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </output>
    );
  }
  if (state === "unavailable") {
    return (
      <div data-testid="templates-unavailable">
        <Notice tone="info" title={copy.templatesUnavailableTitle}>
          {copy.templatesUnavailableBody}
        </Notice>
      </div>
    );
  }
  if (state === "error") {
    return (
      <ErrorState
        title={copy.errorTitle}
        description={copy.errorBody}
        action={
          <Button type="button" variant="secondary" onClick={props.onRetry}>
            {copy.retry}
          </Button>
        }
      />
    );
  }
  if (templates.length === 0) {
    return <EmptyState title={copy.templatesEmptyTitle} description={copy.templatesEmptyBody} />;
  }
  return (
    <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
      {templates.map((t) => (
        <TemplateCard
          key={t.id}
          template={t}
          locale={locale}
          copy={copy}
          busy={busy}
          onDuplicate={props.onDuplicate}
          onDelete={props.onDelete}
        />
      ))}
    </ul>
  );
}

export function DeleteTemplateDialog({
  target,
  copy,
  busy,
  onClose,
  onConfirm,
}: {
  readonly target: TemplateRecord | null;
  readonly copy: ProjectsCopy;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onConfirm: (id: string) => void;
}) {
  if (!target) return null;
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={copy.deleteTemplateTitle}
      description={copy.deleteTemplateDesc(target.name)}
      closeLabel={copy.close}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={busy}
            onClick={() => onConfirm(target.id)}
          >
            {busy ? copy.deleting : copy.confirmDelete}
          </Button>
        </>
      }
    />
  );
}
