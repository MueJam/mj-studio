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
import * as tb from "./studio-topbar-status";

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

export function StudioTopbar(p: StudioTopbarProps) {
  const copy = useStudioCopy();
  const status = tb.formatTopbarStatus(p.source, p.saveState, p.revision, copy);
  const projectMenu: readonly MenuItem[] = [
    { id: "copy", label: copy.topbar.copyJson, onSelect: p.onCopyJson },
    { id: "download", label: copy.topbar.downloadJson, onSelect: p.onDownloadJson },
  ];

  return (
    <header className={styles.topbar} data-testid="studio-topbar">
      <div className={styles.topbarGroup}>
        <a href={`/${p.locale}/projects`} className={tb.TOPBAR_BACK_LINK}>
          <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          <span>{copy.topbar.projects}</span>
        </a>
        <h1 className={styles.topbarTitle}>{p.title}</h1>
        <span data-testid="studio-source-badge" data-source={p.source}>
          <Badge
            tone={status.tone}
            data-testid="cloud-save-status"
            className="rounded-full border px-2.5 py-0.5 text-label"
          >
            {status.label}
          </Badge>
        </span>
        {p.source === "cloud" && p.saveState === "conflict" ? (
          <Button
            type="button"
            variant="danger"
            className="min-h-9 rounded-full px-3 text-small"
            onClick={p.onReloadCloud}
          >
            {copy.cloud.reload}
          </Button>
        ) : null}
        {p.source === "cloud" ? (
          <Button
            type="button"
            variant="secondary"
            className="min-h-9 rounded-full border border-border-subtle px-3 text-small"
            disabled={p.saveState === "saving"}
            onClick={p.onSaveCloud}
          >
            {p.saveState === "saving" ? copy.cloud.saving : copy.cloud.save}
          </Button>
        ) : null}
      </div>

      <div className={styles.topbarGroup}>
        <Button
          type="button"
          variant="ghost"
          className={tb.SOFT_TOPBAR_ACTION}
          onClick={p.onAddOverlay}
        >
          {copy.topbar.addOverlay}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={tb.SOFT_TOPBAR_ACTION}
          onClick={p.onAddCaption}
        >
          {copy.topbar.addCaption}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={tb.SOFT_TOPBAR_ACTION}
          onClick={p.onAddBookmark}
        >
          {copy.topbar.addBookmark}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={tb.SOFT_TOPBAR_ACTION}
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
          triggerClassName={tb.TOPBAR_MENU_TRIGGER}
          trigger={<MoreVertical aria-label={copy.topbar.projectMenuLabel} className="size-4" />}
        />
        <Button
          type="button"
          variant="primary"
          className="min-h-10 rounded-full border border-iris px-4 text-small"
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
