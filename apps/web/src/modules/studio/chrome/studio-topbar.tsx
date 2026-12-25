"use client";

import { ArrowLeft, Download, GitCompareArrows, MoreVertical } from "lucide-react";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Menu, type MenuItem } from "../../../components/ui/menu";
import type { Locale } from "../../../lib/locale";
import styles from "../../../styles/studio/studio-layout.module.css";
import { StudioModalBar } from "../modals/studio-modal-bar";
import type { CloudSaveState } from "../runtime-bridge/use-cloud-project-sync";
import { useStudioCopy } from "./copy";

export interface StudioTopbarProps {
  readonly locale: Locale;
  readonly projectId: string;
  readonly title: string;
  readonly source: "seed" | "opfs" | "cloud";
  readonly saveState: CloudSaveState;
  readonly revision: number;
  readonly onReloadCloud: () => void;
  readonly onSaveCloud: () => void;
  readonly onAddOverlay: () => void;
  readonly onAddCaption: () => void;
  readonly onAddBookmark: () => void;
  readonly onOpenDiff: () => void;
  readonly onOpenExport: () => void;
  readonly onCopyJson: () => void;
  readonly onDownloadJson: () => void;
  readonly onNavigateBilling?: () => void;
  readonly onAnnounce: (message: string) => void;
}

function formatStatus(
  source: "seed" | "opfs" | "cloud",
  saveState: CloudSaveState,
  revision: number,
  copy: ReturnType<typeof useStudioCopy>,
): { readonly label: string; readonly tone: "info" | "success" | "warning" | "error" } {
  if (source !== "cloud") return { label: copy.cloud.localBadge, tone: "info" };
  if (saveState === "saving") return { label: copy.cloud.saving, tone: "info" };
  if (saveState === "saved")
    return { label: `${copy.cloud.savedPrefix} v${revision}`, tone: "success" };
  if (saveState === "conflict") return { label: copy.cloud.conflict, tone: "warning" };
  if (saveState === "error") return { label: copy.cloud.error, tone: "error" };
  return { label: `${copy.cloud.cloudBadge} v${revision}`, tone: "info" };
}

export function StudioTopbar(p: StudioTopbarProps) {
  const copy = useStudioCopy();
  const status = formatStatus(p.source, p.saveState, p.revision, copy);
  const projectMenu: readonly MenuItem[] = [
    { id: "copy", label: copy.topbar.copyJson, onSelect: p.onCopyJson },
    { id: "download", label: copy.topbar.downloadJson, onSelect: p.onDownloadJson },
  ];

  return (
    <header className={styles.topbar} data-testid="studio-topbar">
      <div className={styles.topbarGroup}>
        <a
          href={`/${p.locale}/projects`}
          className="mj-focus-ring inline-flex min-h-10 items-center gap-1.5 rounded-xs border border-border-subtle bg-paper px-3 text-small font-semibold text-ink hover:bg-paper-deep"
        >
          <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          <span>{copy.topbar.projects}</span>
        </a>
        <h1 className={styles.topbarTitle}>{p.title}</h1>
        <span data-testid="studio-source-badge" data-source={p.source}>
          <Badge tone={status.tone} data-testid="cloud-save-status">
            {status.label}
          </Badge>
        </span>
        {p.source === "cloud" && p.saveState === "conflict" ? (
          <Button type="button" variant="danger" onClick={p.onReloadCloud}>
            {copy.cloud.reload}
          </Button>
        ) : null}
        {p.source === "cloud" ? (
          <Button
            type="button"
            variant="secondary"
            disabled={p.saveState === "saving"}
            onClick={p.onSaveCloud}
          >
            {p.saveState === "saving" ? copy.cloud.saving : copy.cloud.save}
          </Button>
        ) : null}
      </div>

      <div className={styles.topbarGroup}>
        <Button type="button" variant="secondary" onClick={p.onAddOverlay}>
          {copy.topbar.addOverlay}
        </Button>
        <Button type="button" variant="secondary" onClick={p.onAddCaption}>
          {copy.topbar.addCaption}
        </Button>
        <Button type="button" variant="secondary" onClick={p.onAddBookmark}>
          {copy.topbar.addBookmark}
        </Button>
        <Button
          type="button"
          variant="secondary"
          data-testid="open-diff-modal"
          onClick={p.onOpenDiff}
        >
          <span className="inline-flex items-center gap-1.5">
            <GitCompareArrows aria-hidden="true" className="size-4" />
            <span>{copy.topbar.diff}</span>
          </span>
        </Button>
        <StudioModalBar
          projectTitle={p.title}
          projectId={p.projectId}
          {...(p.onNavigateBilling !== undefined ? { onNavigateBilling: p.onNavigateBilling } : {})}
          onAnnounce={p.onAnnounce}
        />
        <Menu
          align="end"
          label={copy.topbar.projectMenuLabel}
          items={projectMenu}
          trigger={
            <span className="inline-flex items-center">
              <MoreVertical aria-hidden="true" className="size-4" />
              <span className="sr-only">{copy.topbar.projectMenuLabel}</span>
            </span>
          }
        />
        <Button
          type="button"
          variant="primary"
          data-testid="open-export-modal"
          onClick={p.onOpenExport}
        >
          <span className="inline-flex items-center gap-1.5">
            <Download aria-hidden="true" className="size-4" />
            <span>{copy.topbar.exportCta}</span>
          </span>
        </Button>
      </div>
    </header>
  );
}
