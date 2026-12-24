import { useCallback, useRef, useState } from "react";
import type { StudioTheme } from "../viewport/types";
import type { StudioDrawer } from "../viewport/use-studio-shell";
import type { EditorSnapshot, StudioEditorStore } from "./editor-store";
import { useDismissPopover } from "./studio-popover";
import { StudioTopbarLeft } from "./studio-topbar-left";
import { StudioTopbarRight } from "./studio-topbar-right";
import { StudioTopbarTools } from "./studio-topbar-tools";

export interface StudioTopbarProps {
  readonly editor: EditorSnapshot;
  readonly store: StudioEditorStore;
  readonly theme: StudioTheme;
  readonly drawer: StudioDrawer;
  readonly projectMenuOpen: boolean;
  readonly hasSelection: boolean;
  readonly onProjectMenuOpenChange: (open: boolean) => void;
  readonly onOpenDrawer: (drawer: Exclude<StudioDrawer, null>) => void;
  readonly onCloseDrawer: () => void;
  readonly onToggleTheme: () => void;
  readonly onClearSelection: () => void;
  readonly onAddOverlay: () => void;
  readonly onAddCaption: () => void;
  readonly onAddBookmark: () => void;
  readonly onCopyProject: () => void;
  readonly onDownloadProject: () => void;
  readonly onOpenDiff?: () => void;
}

export function StudioTopbar(p: StudioTopbarProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const projectRef = useRef<HTMLDivElement | null>(null);
  const projectTriggerRef = useRef<HTMLButtonElement | null>(null);
  const exportRef = useRef<HTMLDivElement | null>(null);
  const closeProject = useCallback(
    () => p.onProjectMenuOpenChange(false),
    [p.onProjectMenuOpenChange],
  );
  const closeExport = useCallback(() => setExportOpen(false), []);
  useDismissPopover(projectRef, p.projectMenuOpen, closeProject, projectTriggerRef);
  useDismissPopover(exportRef, exportOpen, closeExport);

  return (
    <header className="studio-topbar">
      <StudioTopbarLeft
        editor={p.editor}
        store={p.store}
        projectMenuOpen={p.projectMenuOpen}
        projectRef={projectRef}
        projectTriggerRef={projectTriggerRef}
        onToggleProjectMenu={() => {
          setExportOpen(false);
          p.onProjectMenuOpenChange(!p.projectMenuOpen);
        }}
      />
      <StudioTopbarTools
        hasSelection={p.hasSelection}
        onClearSelection={p.onClearSelection}
        onAddCaption={p.onAddCaption}
        onAddOverlay={p.onAddOverlay}
        onAddBookmark={p.onAddBookmark}
        {...(p.onOpenDiff !== undefined ? { onOpenDiff: p.onOpenDiff } : {})}
      />
      <StudioTopbarRight
        theme={p.theme}
        drawer={p.drawer}
        exportOpen={exportOpen}
        exportRef={exportRef}
        onOpenDrawer={p.onOpenDrawer}
        onCloseDrawer={p.onCloseDrawer}
        onToggleTheme={p.onToggleTheme}
        onCopyProject={p.onCopyProject}
        onDownloadProject={p.onDownloadProject}
        onToggleExport={() => {
          p.onProjectMenuOpenChange(false);
          setExportOpen((open) => !open);
        }}
        onCloseExport={closeExport}
      />
    </header>
  );
}
