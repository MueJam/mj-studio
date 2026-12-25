"use client";

import { ArrowLeft, Moon, Sun } from "lucide-react";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import type { Locale } from "../../../lib/locale";
import type { StudioTheme } from "../../../studio-runtime/stage/types";
import type { CloudSaveState } from "../runtime-bridge/use-cloud-project-sync";
import type { MobileStudioCopy } from "./mobile-copy";

export interface MobileStudioHeaderProps {
  readonly locale: Locale;
  readonly copy: MobileStudioCopy;
  readonly title: string;
  readonly source: "seed" | "opfs" | "cloud";
  readonly saveState: CloudSaveState;
  readonly revision: number;
  readonly theme: StudioTheme;
  readonly onToggleTheme: () => void;
  readonly onSaveCloud: () => void;
  readonly onReloadCloud: () => void;
}

function statusBadge(
  source: "seed" | "opfs" | "cloud",
  saveState: CloudSaveState,
  revision: number,
  copy: MobileStudioCopy,
): { readonly label: string; readonly tone: "info" | "success" | "warning" | "error" } {
  if (source !== "cloud") return { label: copy.localBadge, tone: "info" };
  if (saveState === "saving") return { label: copy.saving, tone: "info" };
  if (saveState === "saved") return { label: `${copy.savedPrefix} v${revision}`, tone: "success" };
  if (saveState === "conflict") return { label: copy.conflict, tone: "warning" };
  if (saveState === "error") return { label: copy.error, tone: "error" };
  return { label: `${copy.cloudBadge} v${revision}`, tone: "info" };
}

export function MobileStudioHeader(p: MobileStudioHeaderProps) {
  const status = statusBadge(p.source, p.saveState, p.revision, p.copy);
  const themeLabel = p.theme === "dark" ? p.copy.themeLight : p.copy.themeDark;

  return (
    <header
      className="flex items-center justify-between gap-2 border-b border-border-subtle bg-paper-raised ps-[max(0.75rem,env(safe-area-inset-left))] pe-[max(0.75rem,env(safe-area-inset-right))] pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]"
      data-testid="mobile-studio-header"
    >
      <div className="flex min-w-0 items-center gap-2">
        <a
          href={`/${p.locale}/projects`}
          data-testid="go-site"
          aria-label={p.copy.projects}
          className="mj-focus-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xs border border-border-subtle bg-paper text-ink hover:bg-paper-deep"
        >
          <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        </a>
        <h1 className="truncate text-small font-bold text-ink">{p.title}</h1>
        <span data-testid="studio-source-badge" data-source={p.source} className="shrink-0">
          <Badge tone={status.tone}>{status.label}</Badge>
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {p.source === "cloud" && p.saveState === "conflict" ? (
          <Button type="button" variant="danger" onClick={p.onReloadCloud}>
            {p.copy.reload}
          </Button>
        ) : null}
        {p.source === "cloud" ? (
          <Button
            type="button"
            variant="secondary"
            disabled={p.saveState === "saving"}
            onClick={p.onSaveCloud}
          >
            {p.saveState === "saving" ? p.copy.saving : p.copy.save}
          </Button>
        ) : null}
        <button
          type="button"
          aria-label={themeLabel}
          data-testid="mobile-theme-toggle"
          onClick={p.onToggleTheme}
          className="mj-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-xs border border-border-subtle bg-paper text-ink hover:bg-paper-deep"
        >
          {p.theme === "dark" ? (
            <Sun aria-hidden="true" className="size-4" />
          ) : (
            <Moon aria-hidden="true" className="size-4" />
          )}
        </button>
      </div>
    </header>
  );
}
