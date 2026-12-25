import { type DragEvent, useState } from "react";

interface DragStateHandlers {
  readonly onDragEnter: (event: DragEvent<HTMLElement>) => void;
  readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
  readonly onDragLeave: (event: DragEvent<HTMLElement>) => void;
  readonly onDrop: (event: DragEvent<HTMLElement>) => void;
}

export interface MediaDropState {
  readonly dragging: boolean;
  readonly handlers: DragStateHandlers;
}

function hasFiles(event: DragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer.types).includes("Files");
}

export function useMediaDrop(onFiles: (files: readonly File[]) => void): MediaDropState {
  const [dragging, setDragging] = useState(false);
  const handlers: DragStateHandlers = {
    onDragEnter(event) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragOver(event) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDragging(true);
    },
    onDragLeave(event) {
      const related = event.relatedTarget as Node | null;
      if (related !== null && event.currentTarget.contains(related)) return;
      if (hasFiles(event)) setDragging(false);
    },
    onDrop(event) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      const files = Array.from(event.dataTransfer.files);
      if (files.length > 0) onFiles(files);
    },
  };
  return { dragging, handlers };
}
