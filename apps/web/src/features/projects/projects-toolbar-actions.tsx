import type { EditorSnapshot, StudioEditorStore } from "../studio/editor-store";

export interface ProjectsToolbarActionsProps {
  readonly snapshot: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly confirmDelete: boolean;
  readonly importingJson: boolean;
  readonly onDelete: () => void;
  readonly onExport: () => void;
  readonly onImportFile: (file: File | undefined) => void;
}

export default function ProjectsToolbarActions({
  snapshot,
  store,
  confirmDelete,
  importingJson,
  onDelete,
  onExport,
  onImportFile,
}: ProjectsToolbarActionsProps) {
  return (
    <>
      <div className="studio-projects__actions">
        <button
          type="button"
          className="studio-projects__btn"
          data-testid="project-new"
          onClick={() => void store.createProject()}
        >
          New
        </button>
        <button
          type="button"
          className="studio-projects__btn"
          data-testid="project-delete"
          title="Delete the current project from this device"
          onClick={onDelete}
        >
          {confirmDelete ? "Confirm delete" : "Delete"}
        </button>
        <button
          type="button"
          className="studio-projects__btn"
          title="Open a .muejam.json project file"
          onClick={() => document.getElementById("studio-project-import")?.click()}
          disabled={importingJson}
        >
          {importingJson ? "Importing…" : "Import JSON"}
        </button>
        <button
          type="button"
          className="studio-projects__btn"
          data-testid="project-export"
          title="Download the editable .muejam.json project file"
          onClick={onExport}
        >
          Export JSON
        </button>
        <input
          id="studio-project-import"
          className="visually-hidden"
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            onImportFile(file);
            event.target.value = "";
          }}
        />
      </div>

      {snapshot.notice !== null && (
        <p
          className="studio-projects__notice"
          data-tone={snapshot.notice.tone}
          role={snapshot.notice.tone === "error" ? "alert" : "status"}
        >
          {snapshot.notice.message}
        </p>
      )}
    </>
  );
}
