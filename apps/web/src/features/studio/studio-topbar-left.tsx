import type { RefObject } from "react";
import ProjectsToolbar from "../projects/projects-toolbar";
import type { EditorSnapshot, StudioEditorStore } from "./editor-store";
import { ArrowLeft, ChevronDown } from "./studio-icons";

export interface StudioTopbarLeftProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly projectMenuOpen: boolean;
  readonly projectRef: RefObject<HTMLDivElement | null>;
  readonly projectTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly onToggleProjectMenu: () => void;
}

function saveLabel(editor: EditorSnapshot): string {
  if (editor.saveState === "saving") return "Saving";
  if (editor.saveState === "error") return "Save failed";
  return editor.storageLabel === "opfs" ? "Saved locally" : "In memory";
}

export function StudioTopbarLeft(p: StudioTopbarLeftProps) {
  return (
    <div className="studio-topbar__left">
      <a className="studio-icon-btn studio-topbar__back" href="/" aria-label="Back to the site">
        <ArrowLeft />
      </a>
      <div className="studio-project">
        <div className="studio-project__title">
          <h1 className="studio__h1" translate="no">
            {p.editor.project.title}
          </h1>
          <span className="studio-save-state" data-save-state={p.editor.saveState}>
            <span aria-hidden="true" />
            {saveLabel(p.editor)}
          </span>
        </div>
        <button
          ref={p.projectTriggerRef}
          type="button"
          className="studio-icon-btn studio-project__trigger"
          aria-label="Project menu"
          aria-haspopup="dialog"
          aria-expanded={p.projectMenuOpen}
          aria-controls="studio-project-menu"
          data-testid="project-menu-trigger"
          onClick={p.onToggleProjectMenu}
        >
          <ChevronDown />
        </button>
        {p.projectMenuOpen ? (
          <div
            ref={p.projectRef}
            id="studio-project-menu"
            className="studio-popover studio-project-popover"
            role="dialog"
            aria-label="Project controls"
          >
            <ProjectsToolbar snapshot={p.editor} store={p.store} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
