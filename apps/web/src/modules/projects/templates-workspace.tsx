"use client";

import { useCallback, useEffect, useState } from "react";
import { Field, Notice, Select, Tabs } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { getProjectsCopy } from "./projects-copy";
import {
  deleteTemplate,
  duplicateTemplate,
  listTemplates,
  TEMPLATE_CATEGORIES,
  type TemplateCategory,
  type TemplateRecord,
  type TemplateScope,
} from "./templates-api";
import {
  DeleteTemplateDialog,
  type TemplatesLoadState,
  TemplatesStatusBody,
} from "./templates-status-body";

export function TemplatesWorkspace({ locale }: { readonly locale: Locale }) {
  const copy = getProjectsCopy(locale);
  const [scope, setScope] = useState<TemplateScope>("all");
  const [category, setCategory] = useState<TemplateCategory | "all">("all");
  const [state, setState] = useState<TemplatesLoadState>("loading");
  const [templates, setTemplates] = useState<readonly TemplateRecord[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TemplateRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setState("loading");
    setActionError(null);
    const res = await listTemplates({ scope, ...(category !== "all" ? { category } : {}) });
    if (res.kind === "unauthenticated") return window.location.assign(`/${locale}/sign-in`);
    if (res.kind === "ok") {
      setTemplates(res.templates);
      setState("ready");
      return;
    }
    setState(res.kind === "unavailable" ? "unavailable" : "error");
  }, [category, locale, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAction(
    run: () => Promise<{ readonly kind: string; readonly template?: TemplateRecord }>,
    onSuccess: (template?: TemplateRecord) => void,
  ) {
    setBusy(true);
    setActionError(null);
    const res = await run();
    setBusy(false);
    if (res.kind === "ok") onSuccess(res.template);
    else if (res.kind === "unauthenticated") window.location.assign(`/${locale}/sign-in`);
    else setActionError(copy.errorBody);
  }

  const tabs = [
    { value: "all", label: copy.scopeAll, content: null },
    { value: "mine", label: copy.scopeMine, content: null },
    { value: "public", label: copy.scopePublic, content: null },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <Tabs
          label={copy.templatesTabsLabel}
          items={tabs}
          value={scope}
          onValueChange={(next) => setScope(next as TemplateScope)}
        />
        <div className="w-full sm:w-56">
          <Field label={copy.categoryLabel}>
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value as TemplateCategory | "all")}
            >
              <option value="all">{copy.categoryAll}</option>
              {TEMPLATE_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {copy.categoryLabels[item] ?? item}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
      {actionError ? <Notice tone="error">{actionError}</Notice> : null}
      <TemplatesStatusBody
        state={state}
        templates={templates}
        locale={locale}
        copy={copy}
        busy={busy}
        onRetry={() => void load()}
        onDuplicate={(item) =>
          void handleAction(
            () => duplicateTemplate(item.id),
            (created) => {
              if (created) setTemplates((prev) => [created, ...prev]);
            },
          )
        }
        onDelete={setDeleteTarget}
      />
      <DeleteTemplateDialog
        target={deleteTarget}
        copy={copy}
        busy={busy}
        onClose={() => setDeleteTarget(null)}
        onConfirm={(id) =>
          void handleAction(
            () => deleteTemplate(id),
            () => {
              setTemplates((prev) => prev.filter((item) => item.id !== id));
              setDeleteTarget(null);
            },
          )
        }
      />
    </div>
  );
}
