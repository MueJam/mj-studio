import { Clipboard, Download, FileJson } from "./studio-icons";

export interface StudioExportMenuProps {
  readonly onDownloadProject: () => void;
  readonly onCopyProject: () => void;
}

export function StudioExportMenu(p: StudioExportMenuProps) {
  return (
    <div className="studio-popover studio-export-menu" role="menu" aria-label="Export options">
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
  );
}
