import { type FormEvent, useEffect, useRef, useState } from "react";
import type { EditorSnapshot, StudioEditorStore } from "../studio/editor-store";
import ProjectsToolbarActions from "./projects-toolbar-actions";

export interface ProjectsToolbarProps {
  readonly snapshot: EditorSnapshot;
  readonly store: StudioEditorStore;
}

function exportFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "muejam-project"}.muejam.json`;
}

export default function ProjectsToolbar({ snapshot, store }: ProjectsToolbarProps) {
  const [titleDraft, setTitleDraft] = useState(snapshot.project.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [importingJson, setImportingJson] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTitleDraft(snapshot.project.title);
    setConfirmDelete(false);
  }, [snapshot.project.id, snapshot.project.title]);

  const commitTitle = (): void => {
    const next = titleDraft.trim().slice(0, 80) || "Untitled project";
    setTitleDraft(next);
    void store.renameCurrentProject(next);
  };

  const handleTitleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    commitTitle();
    inputRef.current?.blur();
  };

  const handleImportFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    setImportingJson(true);
    try {
      await store.importProjectFile(file);
    } finally {
      setImportingJson(false);
    }
  };

  const handleExport = (): void => {
    const text = store.exportProjectJson();
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = exportFileName(snapshot.project.title);
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };

  const handleDelete = (): void => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setConfirmDelete(false);
    void store.deleteCurrentProject();
  };

  const saveLabel =
    snapshot.saveState === "saving"
      ? "Saving locally"
      : snapshot.saveState === "error"
        ? "Save failed"
        : snapshot.storageLabel === "opfs"
          ? "Saved locally"
          : "In-memory project";

  return (
    <section
      className="studio-projects"
      aria-label="Project controls"
      data-testid="projects-toolbar"
    >
      <div className="studio-projects__head">
        <span className="studio__group-title">Project</span>
        <span className="studio-projects__save" data-save-state={snapshot.saveState}>
          {saveLabel}
        </span>
      </div>

      <form className="studio-projects__row" onSubmit={handleTitleSubmit}>
        <label className="studio-projects__label" htmlFor="studio-project-title">
          Title
        </label>
        <input
          id="studio-project-title"
          className="studio-projects__input"
          name="project-title"
          type="text"
          maxLength={80}
          value={titleDraft}
          onChange={(event) => setTitleDraft(event.target.value)}
          onBlur={commitTitle}
          data-testid="project-title-input"
        />
      </form>

      <div className="studio-projects__row">
        <label className="studio-projects__label" htmlFor="studio-project-switcher">
          Open
        </label>
        <select
          id="studio-project-switcher"
          className="studio-projects__select"
          value={snapshot.project.id}
          onChange={(event) => void store.switchProject(event.target.value)}
          data-testid="project-switcher"
        >
          {snapshot.projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.title}
            </option>
          ))}
        </select>
      </div>

      <ProjectsToolbarActions
        snapshot={snapshot}
        store={store}
        confirmDelete={confirmDelete}
        importingJson={importingJson}
        onDelete={handleDelete}
        onExport={handleExport}
        onImportFile={(file) => void handleImportFile(file)}
      />
    </section>
  );
}
