"use client";

import { type DragEvent, useCallback, useState } from "react";
import type { StudioEditorStore } from "../../../studio-runtime/store/editor-store";

export interface UseStudioDropImportResult {
  readonly dragging: boolean;
  readonly importFiles: (files: readonly File[]) => Promise<void>;
  readonly handlers: {
    readonly onDragEnter: (event: DragEvent<HTMLDivElement>) => void;
    readonly onDragOver: (event: DragEvent<HTMLDivElement>) => void;
    readonly onDragLeave: (event: DragEvent<HTMLDivElement>) => void;
    readonly onDrop: (event: DragEvent<HTMLDivElement>) => void;
  };
}

export function useStudioDropImport(
  store: StudioEditorStore,
  importingPrefix: string,
  onAnnounce: (message: string) => void,
): UseStudioDropImportResult {
  const [dragging, setDragging] = useState(false);

  const importFiles = useCallback(
    async (files: readonly File[]): Promise<void> => {
      if (files.length === 0) return;
      onAnnounce(`${importingPrefix} ${files.length}…`);
      await store.importFiles(files);
    },
    [importingPrefix, onAnnounce, store],
  );

  const onDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(true);
  }, []);

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
  }, []);

  const onDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      void importFiles(Array.from(event.dataTransfer.files));
    },
    [importFiles],
  );

  return { dragging, importFiles, handlers: { onDragEnter, onDragOver, onDragLeave, onDrop } };
}
