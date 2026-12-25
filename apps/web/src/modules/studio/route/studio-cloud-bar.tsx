"use client";

import { Button } from "../../../components/ui";
import type { Locale } from "../../../lib/locale";
import type { CloudSaveState } from "../runtime-bridge/use-cloud-project-sync";

function getCloudBarCopy(locale: Locale) {
  return locale === "ar"
    ? {
        projects: "المشاريع",
        save: "حفظ سحابي",
        saving: "جارٍ الحفظ…",
        saved: "تم الحفظ",
        error: "تعذّر الحفظ",
        conflict: "تعارض إصدار (409) — حُدّث المشروع من جلسة أخرى",
        reload: "تحديث النسخة",
        localBadge: "محلي",
      }
    : {
        projects: "Projects",
        save: "Save to Cloud",
        saving: "Saving…",
        saved: "Saved",
        error: "Save failed",
        conflict: "Revision conflict (409) — updated elsewhere",
        reload: "Reload latest",
        localBadge: "Local",
      };
}

function formatCloudStatus(
  saveState: CloudSaveState,
  revision: number,
  copy: ReturnType<typeof getCloudBarCopy>,
): string | null {
  if (saveState === "saving") return copy.saving;
  if (saveState === "saved") return `${copy.saved} (v${revision})`;
  if (saveState === "conflict") return copy.conflict;
  if (saveState === "error") return copy.error;
  return null;
}

export interface StudioCloudBarProps {
  readonly locale: Locale;
  readonly title: string;
  readonly source: "seed" | "opfs" | "cloud";
  readonly saveState: CloudSaveState;
  readonly revision: number;
  readonly onReload: () => void;
  readonly onSave: () => void;
}

function CloudBarActions(p: {
  readonly saveState: CloudSaveState;
  readonly revision: number;
  readonly copy: ReturnType<typeof getCloudBarCopy>;
  readonly onReload: () => void;
  readonly onSave: () => void;
}) {
  const statusText = formatCloudStatus(p.saveState, p.revision, p.copy);
  const isAlert = p.saveState === "conflict" || p.saveState === "error";
  return (
    <div className="flex items-center gap-2">
      {statusText !== null ? (
        <span
          role={isAlert ? "alert" : "status"}
          data-testid="cloud-save-status"
          className="text-label text-ink-muted"
        >
          {statusText}
        </span>
      ) : null}
      {p.saveState === "conflict" ? (
        <Button type="button" variant="danger" onClick={p.onReload}>
          {p.copy.reload}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        disabled={p.saveState === "saving"}
        onClick={p.onSave}
      >
        {p.saveState === "saving" ? p.copy.saving : p.copy.save}
      </Button>
    </div>
  );
}

export function StudioCloudBar(p: StudioCloudBarProps) {
  const copy = getCloudBarCopy(p.locale);
  return (
    <div
      data-surface="studio-bar"
      className="flex items-center justify-between gap-3 border-b border-border-subtle bg-paper-raised px-4 py-1.5 text-small text-ink"
    >
      <div className="flex items-center gap-3">
        <a
          href={`/${p.locale}/projects`}
          className="inline-flex min-h-9 items-center font-semibold text-ink hover:text-iris"
        >
          {copy.projects}
        </a>
        <span className="text-ink-muted">{p.title}</span>
        {p.source !== "cloud" ? (
          <span className="font-mono text-label text-ink-muted">{copy.localBadge}</span>
        ) : null}
      </div>
      {p.source === "cloud" ? (
        <CloudBarActions
          saveState={p.saveState}
          revision={p.revision}
          copy={copy}
          onReload={p.onReload}
          onSave={p.onSave}
        />
      ) : null}
    </div>
  );
}
