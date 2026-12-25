import { useCallback } from "react";
import type { StudioEditorStore } from "./editor-store";
import { downloadProjectJson } from "./studio-project-export";

/** Download / clipboard project JSON actions with graceful fallback when the clipboard is blocked. */
export function useProjectFileActions(
  store: StudioEditorStore,
  announce: (message: string) => void,
) {
  const handleDownloadProject = useCallback(() => {
    void downloadProjectJson(store, store.getSnapshot().project.title).then(
      () => announce("Project file downloaded."),
      () => announce("Could not export project JSON."),
    );
  }, [announce, store]);
  const handleCopyProject = useCallback(() => {
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    const fallbackDownload = (): void => {
      void downloadProjectJson(store, store.getSnapshot().project.title).then(
        () => announce("Project file downloaded."),
        () => announce("Could not export project JSON."),
      );
    };
    if (clipboard?.writeText === undefined) {
      fallbackDownload();
      announce("Clipboard unavailable — downloaded project file instead.");
      return;
    }
    void store
      .exportProjectJson()
      .then((json) => clipboard.writeText(json))
      .then(
        () => announce("Project JSON copied to clipboard."),
        () => {
          fallbackDownload();
          announce("Clipboard blocked — downloaded project file instead.");
        },
      );
  }, [announce, store]);
  return { handleCopyProject, handleDownloadProject };
}
