import { lazy, Suspense, useState } from "react";
import type { ExportDialogProps } from "../export/export-dialog";
import { Clipboard, Download, FileJson, Film } from "./studio-icons";

const LazyExportDialog = lazy(() => import("../export/export-dialog"));

export interface StudioExportMenuProps {
  readonly onDownloadProject: () => void;
  readonly onCopyProject: () => void;
  readonly projectTitle?: string;
  readonly timelineDurationFlicks?: number;
  readonly prepareRuntime?: ExportDialogProps["prepareRuntime"];
}

export function StudioExportMenu(p: StudioExportMenuProps) {
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <>
      <div className="studio-popover studio-export-menu" role="menu" aria-label="Export options">
        <button
          type="button"
          role="menuitem"
          className="studio-export-menu__item"
          data-testid="export-video-dialog-trigger"
          onClick={() => setDialogOpen(true)}
        >
          <span className="studio-export-menu__icon">
            <Film />
          </span>
          <span className="studio-export-menu__copy">
            <strong>Export video</strong>
            <small>MP4 / WebM hardware render with presets</small>
          </span>
          <Download className="studio-export-menu__trail" />
        </button>
        <button
          type="button"
          role="menuitem"
          className="studio-export-menu__item"
          data-testid="export-project-json"
          onClick={p.onDownloadProject}
        >
          <span className="studio-export-menu__icon">
            <FileJson />
          </span>
          <span className="studio-export-menu__copy">
            <strong>Project file</strong>
            <small>.muejam.json - editable project backup</small>
          </span>
          <Download className="studio-export-menu__trail" />
        </button>
        <button
          type="button"
          role="menuitem"
          className="studio-export-menu__item"
          data-testid="copy-project-json"
          onClick={p.onCopyProject}
        >
          <span className="studio-export-menu__icon">
            <Clipboard />
          </span>
          <span className="studio-export-menu__copy">
            <strong>Copy project JSON</strong>
            <small>Share the editable project text</small>
          </span>
        </button>
      </div>
      {dialogOpen ? (
        <Suspense fallback={null}>
          <LazyExportDialog
            {...(p.projectTitle !== undefined ? { projectTitle: p.projectTitle } : {})}
            {...(p.timelineDurationFlicks !== undefined
              ? { timelineDurationFlicks: p.timelineDurationFlicks }
              : {})}
            {...(p.prepareRuntime !== undefined ? { prepareRuntime: p.prepareRuntime } : {})}
            onClose={() => setDialogOpen(false)}
          />
        </Suspense>
      ) : null}
    </>
  );
}
